/**
 * The app's state: signals behind functions. Pages read the accessors and
 * call the actions; the sidecar is the only source of data.
 *
 * A session's view is folded here from `session.events` with oar's own
 * `reduceSessionView` (`@angel-engine/view`'s `foldStreams`, the fold the
 * sidecar restores with), stream by stream in `(openN, seq)` order.
 */
import { colorScheme, setColorScheme, signal } from "nsh";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter, SessionStreamItem } from "@angel-engine/server";
import type { ListModelsResult, SessionCapabilityDeclaration, SessionView, ViewTurn } from "@botiverse/oar/browser";
import { initialSessionView, reduceSessionView } from "@botiverse/oar/observe";
import { queueEntries, type QueueEntry } from "@angel-engine/view";
import { connect, type Client, type Connection } from "./sidecar";

type Outputs = inferRouterOutputs<AppRouter>;
export type RuntimeSummary = Outputs["runtime"]["list"][number];
export type ProjectRow = Outputs["project"]["list"][number];
export type SessionRow = Outputs["session"]["list"][number];
export type OpenedSession = Outputs["session"]["create"];
export type SearchHit = Outputs["session"]["search"][number];

export type Status =
  | { readonly kind: "connecting" }
  | { readonly kind: "ready"; readonly dataDir: string; readonly binary: string }
  | { readonly kind: "failed"; readonly message: string };

export type ComposerMode = "steer" | "queue";
export type ModelMenuAnchor = "header" | "composer" | "empty";

const status = signal<Status>({ kind: "connecting" });
const runtimes = signal<RuntimeSummary[]>([]);
const runtimeId = signal<string | null>(null);
const capabilities = signal<SessionCapabilityDeclaration | null>(null);
const models = signal<ListModelsResult | null>(null);
const modelsByRuntime = signal<Record<string, ListModelsResult>>({});
const modelId = signal<string | null>(null);
const cwd = signal("");
const projects = signal<ProjectRow[]>([]);
const sessions = signal<SessionRow[]>([]);
const currentId = signal<string | null>(null);
const view = signal<SessionView>(initialSessionView());
const synced = signal(false);
/** The stream of the open the sidecar holds for the current session, `null` while it holds none. */
const liveStream = signal<string | null>(null);
/** The current session as this app opened it (create / resume): its controls. */
const opened = signal<OpenedSession | null>(null);
/** Capabilities of the current session's runtime, before it is opened. */
const sessionCaps = signal<SessionCapabilityDeclaration | null>(null);
/** `git diff` after each turn, by turn id (live only). */
const diffs = signal<Record<string, string>>({});
const draft = signal("");
const attachments = signal<string[]>([]);
const error = signal<string | null>(null);
const pending = signal(false);

// UI-local state (never touches backend contracts)
const composerMode = signal<ComposerMode>("steer");
const inFlightQueuedIds = signal<string[]>([]);
const dismissedQueueKeys = signal<string[]>([]);
const sidebarOpen = signal(false);
const searchOpen = signal(false);
const searchQuery = signal("");
/** `session.search` for the current query: the sidecar searches titles, projects and the inputs sent. */
const searchHits = signal<SearchHit[]>([]);
const searching = signal(false);
const settingsOpen = signal(false);
const openModelMenu = signal<ModelMenuAnchor | null>(null);
const projectMenuOpen = signal(false);
const sessionUnsentCounts = signal<Record<string, number>>({});
const sessionRunningMap = signal<Record<string, boolean>>({});
const turnStartedAt = signal<number | null>(null);
const elapsedNow = signal<number>(Date.now());

let connection: Connection | null = null;
let unsubscribe: (() => void) | null = null;
let badgeRefreshToken = 0;
let runningTimer: ReturnType<typeof setInterval> | null = null;

const client = (): Client => {
  if (!connection) throw new Error("not connected");
  return connection.client;
};

function report(e: unknown) {
  error.set(e instanceof Error ? e.message : String(e));
}

function syncRunningTimer(running: boolean) {
  if (running) {
    if (turnStartedAt() === null) turnStartedAt.set(Date.now());
    if (!runningTimer) {
      runningTimer = setInterval(() => elapsedNow.set(Date.now()), 1000);
    }
  } else {
    turnStartedAt.set(null);
    if (runningTimer) {
      clearInterval(runningTimer);
      runningTimer = null;
    }
  }
}

// --- reads -------------------------------------------------------------------

export const appStatus = () => status();
export const runtimeList = () => runtimes();
export const selectedRuntime = () => runtimeId();
export const runtimeCapabilities = () => capabilities();
export const modelList = () => models();
export const allModelsByRuntime = () => modelsByRuntime();
export const selectedModel = () => modelId();
export const workingDirectory = () => cwd();
export const projectList = () => projects();
export const sessionList = () => sessions();
export const currentSessionId = () => currentId();
export const currentSession = () => sessions().find((s) => s.id === currentId()) ?? null;
export const sessionView = () => view();
export const isSynced = () => synced();
export const turnDiff = (turnId: string) => diffs()[turnId];
export const composerText = () => draft();
export const composerImages = () => attachments();
export const lastError = () => error();
export const isPending = () => pending();

export const isDark = () => colorScheme() === "dark";
export const isSidebarOpen = () => sidebarOpen();
export const isSearchOpen = () => searchOpen();
export const currentSearchQuery = () => searchQuery();
export const searchResults = () => searchHits();
export const isSearching = () => searching();
export const isSettingsOpen = () => settingsOpen();
export const activeModelMenu = () => openModelMenu();
export const isModelMenuOpen = () => openModelMenu() !== null;
export const isProjectMenuOpen = () => projectMenuOpen();
export const unsentCountOf = (sessionId: string) => sessionUnsentCounts()[sessionId] ?? 0;
export const isSessionRunning = (sessionId: string) =>
  currentId() === sessionId ? isRunning() : (sessionRunningMap()[sessionId] ?? false);

export const thinkingSeconds = () => {
  const startMs = turnStartedAt();
  if (!isRunning() || startMs === null) return 0;
  return Math.max(1, Math.floor((elapsedNow() - startMs) / 1000));
};

/** The runtime id of the current session, else the selected one: what `classifyTool` is asked with. */
export const viewRuntime = () => currentSession()?.runtime ?? runtimeId() ?? "";

/** A turn is running in the current session. */
export const isRunning = () => view().status.kind === "running";

/**
 * What the composer offers, from capabilities only (never a runtime's name):
 * the opened session's own controls once this app opened it, else what its
 * runtime declares before opening (`sessionCapabilities`).
 */
export const controls = () => {
  const open = opened();
  const declared = currentId() ? sessionCaps() : capabilities();
  return {
    steer: open ? open.controls.steer : declared?.steer === true,
    withdraw: open ? open.controls.withdraw : false,
    images: open ? open.capabilities.images : declared?.images === true,
    durableQueue: open ? open.capabilities.queue.durable : null,
  };
};

export const activeComposerMode = (): ComposerMode => (controls().steer ? composerMode() : "queue");

/**
 * The queue: oar's adapter queue × each input's state, nothing stored.
 * Augmented locally for runtimes without native `adapterQueue` frames while
 * a queued input from this app is in flight during an active turn.
 */
export const queue = (): QueueEntry[] => {
  const currentView = view();
  const base = queueEntries(currentView, liveStream());
  const dismissed = new Set(dismissedQueueKeys());
  const entries = base.filter((e) => !dismissed.has(e.key));
  const seenIds = new Set(entries.map((e) => e.inputId).filter((id): id is string => Boolean(id)));
  const flight = inFlightQueuedIds();
  if (flight.length > 0 && currentView.status.kind === "running") {
    for (const input of currentView.conversation.inputs.values()) {
      if (
        input.inputId &&
        flight.includes(input.inputId) &&
        !seenIds.has(input.inputId) &&
        !dismissed.has(input.id) &&
        (input.state === "pending" || input.state === "accepted") &&
        input.turn === undefined
      ) {
        entries.push({
          key: input.id,
          inputId: input.inputId,
          text: input.input,
          images: input.images ?? [],
          state: input.state,
          ...(input.reason ? { reason: input.reason } : {}),
          held: true,
          unsent: false,
        });
        seenIds.add(input.inputId);
      }
    }
  }
  return entries;
};

export const queuedInputIds = (): Set<string> => {
  const ids = new Set<string>();
  for (const entry of queue()) {
    if (entry.inputId) ids.add(entry.inputId);
  }
  return ids;
};

// --- startup -----------------------------------------------------------------

/** Starts the sidecar and loads what the UI shows first. */
export async function start(args: string[] = []) {
  try {
    connection = await connect(args);
    void connection.closed.then((message) => status.set({ kind: "failed", message: `sidecar exited: ${message}` }));
    status.set({ kind: "ready", dataDir: connection.dataDir, binary: connection.sidecar.binary });
    const [list, projectRows, lastRuntime, lastCwd, savedScheme] = await Promise.all([
      connection.client.runtime.list.query(),
      connection.client.project.list.query(),
      connection.client.settings.get.query({ key: "lastRuntime" }),
      connection.client.settings.get.query({ key: "lastCwd" }),
      connection.client.settings.get.query({ key: "colorScheme" }),
    ]);
    runtimes.set(list);
    projects.set(projectRows);
    const schemeVal: unknown = savedScheme.value;
    if (schemeVal === "light" || schemeVal === "dark") {
      setColorScheme(schemeVal);
    }
    if (typeof lastCwd.value === "string" && lastCwd.value.length > 0) {
      cwd.set(lastCwd.value);
    } else if (projectRows[0]) {
      cwd.set(projectRows[0].path);
    }
    await refreshSessions();
    const preferred = typeof lastRuntime.value === "string" ? lastRuntime.value : null;
    const available = list.filter((r) => r.installation.kind === "available");
    const initial = available.find((r) => r.id === preferred) ?? available[0];
    // Only when the user has not chosen one meanwhile.
    if (initial && runtimeId() === null) await selectRuntime(initial.id);
    // Preload primary runtime models in the background for the model popover.
    for (const id of ["claude", "codex"]) {
      if (available.some((r) => r.id === id)) void ensureModelsLoaded(id);
    }
  } catch (e) {
    status.set({ kind: "failed", message: e instanceof Error ? e.message : String(e) });
  }
}

export function stop() {
  syncRunningTimer(false);
  unsubscribe?.();
  connection?.sidecar.stop();
}

export async function refreshSessions() {
  const [sessionRows, projectRows] = await Promise.all([
    client().session.list.query(),
    client().project.list.query(),
  ]);
  sessions.set(sessionRows);
  projects.set(projectRows);
  void refreshSidebarBadges(sessionRows);
}

async function refreshSidebarBadges(rows: readonly SessionRow[]) {
  const token = ++badgeRefreshToken;
  const active = currentId();
  for (const row of rows.slice(0, 20)) {
    if (token !== badgeRefreshToken || !connection) return;
    if (row.id === active) continue;
    await peekSessionBadge(row.id, () => token !== badgeRefreshToken || currentId() === row.id);
  }
}

function peekSessionBadge(sessionId: string, cancelled: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (!connection || cancelled()) return resolve();
    let v = initialSessionView();
    let lastStream: string | null = null;
    let done = false;
    let sub: { unsubscribe: () => void } | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      sub?.unsubscribe();
      resolve();
    };
    const timer = setTimeout(finish, 1500);
    try {
      sub = client().session.events.subscribe(
        { sessionId },
        {
          onData: (raw) => {
            if (cancelled()) {
              clearTimeout(timer);
              return finish();
            }
            const item = raw as SessionStreamItem;
            if (item.kind === "record") {
              v = reduceSessionView(v, item.record, item.streamId);
              lastStream = item.streamId;
            } else if (item.kind === "synced") {
              clearTimeout(timer);
              const entries = queueEntries(v, item.live ? lastStream : null);
              const unsent = entries.filter((e) => e.unsent).length;
              sessionUnsentCounts.update((prev) => ({ ...prev, [sessionId]: unsent }));
              sessionRunningMap.update((prev) => ({ ...prev, [sessionId]: item.live && v.status.kind === "running" }));
              finish();
            }
          },
          onError: () => {
            clearTimeout(timer);
            finish();
          },
        },
      );
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

// --- UI controls -------------------------------------------------------------

export function toggleColorScheme() {
  const next = colorScheme() === "dark" ? "light" : "dark";
  setColorScheme(next);
  if (connection) void client().settings.set.mutate({ key: "colorScheme", value: next }).catch(() => {});
}

export function setSidebarOpen(open: boolean) {
  sidebarOpen.set(open);
}

export function setSearchOpen(open: boolean) {
  searchOpen.set(open);
  if (!open) {
    searchQuery.set("");
    searchHits.set([]);
  } else {
    void runSearch("");
  }
}

let searchToken = 0;
let searchTimer: ReturnType<typeof setTimeout> | null = null;

/** Asks the sidecar (`session.search`); a later query wins over an earlier answer. */
export async function runSearch(q: string) {
  const token = ++searchToken;
  if (!connection) return;
  searching.set(true);
  try {
    const hits = await client().session.search.query({ query: q.trim(), limit: 30 });
    if (token === searchToken) searchHits.set(hits);
  } catch (e) {
    if (token === searchToken) report(e);
  } finally {
    if (token === searchToken) searching.set(false);
  }
}

export function setSearchQuery(q: string) {
  searchQuery.set(q);
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => void runSearch(q), 120);
}

export function setSettingsOpen(open: boolean) {
  settingsOpen.set(open);
}

export function setActiveModelMenu(anchor: ModelMenuAnchor | null) {
  openModelMenu.set(anchor);
  if (anchor !== null) {
    for (const r of runtimes()) {
      if (r.installation.kind === "available" && (r.id === "claude" || r.id === "codex" || r.id === viewRuntime())) {
        void ensureModelsLoaded(r.id);
      }
    }
  }
}

export function setProjectMenuOpen(open: boolean) {
  projectMenuOpen.set(open);
}

export function setComposerMode(mode: ComposerMode) {
  if (mode === "steer" && !controls().steer) return;
  composerMode.set(mode);
}

export function toggleComposerMode() {
  if (!controls().steer) {
    composerMode.set("queue");
    return;
  }
  composerMode.set(composerMode() === "steer" ? "queue" : "steer");
}

// --- agent, model and project ------------------------------------------------

export async function ensureModelsLoaded(id: string) {
  if (modelsByRuntime()[id]) return modelsByRuntime()[id];
  try {
    const list = await client().runtime.models.query({ runtime: id });
    modelsByRuntime.update((prev) => ({ ...prev, [id]: list }));
    return list;
  } catch {
    return null;
  }
}

export async function selectRuntime(id: string) {
  runtimeId.set(id);
  capabilities.set(null);
  models.set(modelsByRuntime()[id] ?? null);
  modelId.set(null);
  try {
    const [caps, list, lastModel] = await Promise.all([
      client().runtime.capabilities.query({ runtime: id }),
      client().runtime.models.query({ runtime: id }),
      client().settings.get.query({ key: `lastModel:${id}` }),
    ]);
    if (runtimeId() !== id) return;
    capabilities.set(caps);
    models.set(list);
    modelsByRuntime.update((prev) => ({ ...prev, [id]: list }));
    const remembered = typeof lastModel.value === "string" ? lastModel.value : null;
    if (remembered && list.kind === "ok" && list.models.some((m) => m.id === remembered)) modelId.set(remembered);
    await client().settings.set.mutate({ key: "lastRuntime", value: id });
  } catch (e) {
    report(e);
  }
}

/** `null`: the runtime's own default (nothing is assumed here). */
export async function selectModel(id: string | null) {
  modelId.set(id);
  const runtime = runtimeId();
  if (runtime) await client().settings.set.mutate({ key: `lastModel:${runtime}`, value: id }).catch(report);
}

export async function selectRuntimeAndModel(rId: string, mId: string | null) {
  const session = currentSession();
  if (session && session.runtime !== rId) {
    // A session keeps its runtime: another agent is a new session (created on the first send).
    enterNewChat();
  }
  if (runtimeId() !== rId) {
    await selectRuntime(rId);
  }
  await selectModel(mId);
  const now = currentSession();
  if (now && now.runtime === rId && (now.model ?? null) !== mId) await switchSessionModel(now.id, mId);
}

/** `session.setModel`: the sidecar reopens the (idle) session on the model, resuming it natively. */
export async function switchSessionModel(sessionId: string, model: string | null) {
  if (isRunning()) {
    report("本回合进行中，结束后再切换模型");
    return;
  }
  pending.set(true);
  try {
    const reopened = await client().session.setModel.mutate({ sessionId, model });
    if (currentId() === sessionId) opened.set(reopened);
    await refreshSessions();
  } catch (e) {
    report(e);
  } finally {
    pending.set(false);
  }
}

export function setWorkingDirectory(path: string) {
  cwd.set(path);
}

export async function openProject(path: string): Promise<boolean> {
  const folder = path.trim();
  if (!folder.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(folder)) {
    report("请输入文件夹的绝对路径");
    return false;
  }
  try {
    await client().project.open.mutate({ path: folder });
    cwd.set(folder);
    await client().settings.set.mutate({ key: "lastCwd", value: folder });
    projects.set(await client().project.list.query());
    error.set(null);
    return true;
  } catch (e) {
    report(e);
    return false;
  }
}

// --- sessions ----------------------------------------------------------------

/** Folds incoming items once per tick: replaying a long history is one update, not one per record. */
let buffer: SessionStreamItem[] = [];
let flushScheduled = false;

function flush() {
  flushScheduled = false;
  const items = buffer;
  buffer = [];
  let next = view();
  let nextDiffs: Record<string, string> | null = null;
  for (const item of items) {
    if (item.kind === "record") {
      next = reduceSessionView(next, item.record, item.streamId);
      if (synced()) liveStream.set(item.streamId);
    } else if (item.kind === "synced") {
      synced.set(true);
      if (!item.live) liveStream.set(null);
    } else if (item.kind === "git_diff") {
      // The diff belongs to the turn that just ended: the last one with an outcome.
      const turn = [...next.messages].reverse().find((m): m is ViewTurn => m.kind === "turn" && m.outcome !== undefined);
      if (turn && item.diff.trim().length > 0) nextDiffs = { ...(nextDiffs ?? diffs()), [turn.id]: item.diff };
    }
  }
  view.set(next);
  const running = next.status.kind === "running";
  syncRunningTimer(running);
  if (!running) {
    if (inFlightQueuedIds().length > 0) inFlightQueuedIds.set([]);
  } else if (inFlightQueuedIds().length > 0) {
    const adapterQueued = new Set((next.statusState?.adapterQueue?.inputs ?? []).map((i) => i.inputId));
    const remaining = inFlightQueuedIds().filter((id) => {
      if (adapterQueued.has(id)) return false;
      for (const inp of next.conversation.inputs.values()) {
        if (inp.inputId === id) {
          return (inp.state === "pending" || inp.state === "accepted") && inp.turn === undefined;
        }
      }
      return true;
    });
    if (remaining.length !== inFlightQueuedIds().length) inFlightQueuedIds.set(remaining);
  }
  const activeId = currentId();
  if (activeId) {
    const unsent = queueEntries(next, liveStream()).filter((e) => e.unsent).length;
    sessionUnsentCounts.update((prev) => ({ ...prev, [activeId]: unsent }));
    sessionRunningMap.update((prev) => ({ ...prev, [activeId]: running }));
  }
  if (nextDiffs) {
    diffs.set(nextDiffs);
    // A git diff follows each turn's end: titles and order changed then.
    void refreshSessions().catch(report);
  }
}

function onItem(item: SessionStreamItem) {
  buffer.push(item);
  if (!flushScheduled) {
    flushScheduled = true;
    setTimeout(flush, 16);
  }
}

export function enterNewChat() {
  unsubscribe?.();
  unsubscribe = null;
  buffer = [];
  syncRunningTimer(false);
  currentId.set(null);
  view.set(initialSessionView());
  synced.set(false);
  liveStream.set(null);
  diffs.set({});
  opened.set(null);
  sessionCaps.set(null);
  error.set(null);
  inFlightQueuedIds.set([]);
  dismissedQueueKeys.set([]);
  sidebarOpen.set(false);
}

/** Shows session `id`: its records from disk, then live ones. */
export async function openSession(id: string, openedNow: OpenedSession | null = null) {
  unsubscribe?.();
  buffer = [];
  syncRunningTimer(false);
  currentId.set(id);
  view.set(initialSessionView());
  synced.set(false);
  liveStream.set(null);
  diffs.set({});
  opened.set(openedNow);
  sessionCaps.set(null);
  error.set(null);
  inFlightQueuedIds.set([]);
  dismissedQueueKeys.set([]);
  sidebarOpen.set(false);
  const subscription = client().session.events.subscribe(
    { sessionId: id },
    {
      onData: (item) => onItem(item as SessionStreamItem),
      onError: (e) => report(e),
    },
  );
  unsubscribe = () => subscription.unsubscribe();
  const row = sessions().find((s) => s.id === id);
  if (row) {
    void ensureModelsLoaded(row.runtime);
    const project = projects().find((p) => p.id === row.projectId);
    if (project) cwd.set(project.path);
    if (!openedNow) {
      sessionCaps.set(await client().runtime.capabilities.query({ runtime: row.runtime }).catch(() => null));
    }
  }
}

/** A new session with the selected agent, model and folder. */
export async function newSession(): Promise<string | null> {
  const runtime = runtimeId();
  const folder = cwd().trim();
  if (!runtime) return (report("请先选择一个 agent"), null);
  if (!folder.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(folder)) return (report("请输入文件夹的绝对路径"), null);
  pending.set(true);
  try {
    const model = modelId();
    const created = await client().session.create.mutate({ runtime, cwd: folder, ...(model ? { model } : {}) });
    await client().settings.set.mutate({ key: "lastCwd", value: folder });
    await refreshSessions();
    await openSession(created.session.id, created);
    return created.session.id;
  } catch (e) {
    report(e);
    return null;
  } finally {
    pending.set(false);
  }
}

async function ensureOpened(id: string) {
  if (opened()?.session.id === id) return;
  const resumed = await client().session.resume.mutate({ sessionId: id });
  if (currentId() === id) opened.set(resumed);
}

// --- composer ----------------------------------------------------------------

export function setComposerText(text: string) {
  draft.set(text);
}

/** Adds image files by absolute path or `file:` URL (a drop, a paste of copied files). */
export function addImages(paths: string[]) {
  const absolute = paths
    .map((p) => (p.startsWith("file://") ? decodeURIComponent(p.replace(/^file:\/\/(localhost)?/, "")) : p))
    .filter((p) => p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p));
  if (absolute.length > 0) attachments.set([...attachments(), ...absolute.filter((p) => !attachments().includes(p))]);
}

export function removeImage(path: string) {
  attachments.set(attachments().filter((p) => p !== path));
}

type InputKind = "prompt" | "steer" | "queue";

/** Sends the composer's text and images as a prompt, a steer or a queued input. */
export async function submit(kind: InputKind) {
  const text = draft().trim();
  const images = attachments();
  if (text.length === 0 && images.length === 0) return;
  pending.set(true);
  error.set(null);
  let queuedId: string | null = null;
  try {
    let id = currentId();
    if (!id) id = await newSession();
    if (!id) return;
    await ensureOpened(id);
    const input = { sessionId: id, text, ...(images.length > 0 ? { images } : {}) };
    if (kind === "queue") {
      queuedId = crypto.randomUUID();
      inFlightQueuedIds.update((prev) => [...prev, queuedId!]);
    }
    const outcome =
      kind === "steer"
        ? await client().session.steer.mutate(input)
        : kind === "queue"
          ? await client().session.queue.mutate({ ...input, inputId: queuedId! })
          : await client().session.prompt.mutate(input);
    if (outcome.kind === "rejected") {
      if (queuedId) inFlightQueuedIds.update((prev) => prev.filter((item) => item !== queuedId));
      report(`${kind} rejected (${outcome.code}): ${outcome.reason}`);
      return;
    }
    draft.set("");
    attachments.set([]);
    void refreshSessions();
  } catch (e) {
    if (queuedId) inFlightQueuedIds.update((prev) => prev.filter((item) => item !== queuedId));
    report(e);
  } finally {
    pending.set(false);
  }
}

export async function abort() {
  const id = currentId();
  if (!id) return;
  try {
    const outcome = await client().session.abort.mutate({ sessionId: id });
    if (outcome.kind === "rejected") report(`abort rejected (${outcome.code}): ${outcome.reason}`);
  } catch (e) {
    report(e);
  }
}

export async function withdraw(inputId: string) {
  const id = currentId();
  if (!id) return;
  try {
    const outcome = await client().session.withdraw.mutate({ sessionId: id, inputId });
    if (outcome.kind === "rejected") {
      report(`withdraw rejected (${outcome.code}): ${outcome.reason}`);
      return;
    }
    inFlightQueuedIds.update((prev) => prev.filter((item) => item !== inputId));
  } catch (e) {
    report(e);
  }
}

/** Puts an unsent input back into the composer: the user decides whether to send it again. */
export function restoreToComposer(entry: QueueEntry) {
  draft.set(entry.text);
  attachments.set(entry.images.map((image) => image.path));
}

/**
 * What the queue tray can do with an entry, by what is true of it (never a runtime's name):
 * - `held` with `withdraw`: oar holds it, so it can be taken back (edit, withdraw, send now = withdraw + deliver);
 * - `unsent`: it never reached the runtime (dropped, or held by a process that is gone): it is only history here;
 * - otherwise the runtime already has it and nothing can take it back.
 */
export function queueEntryActions(entry: QueueEntry): { withdrawable: boolean; reason: string | null } {
  if (entry.unsent) return { withdrawable: true, reason: null };
  if (entry.held && controls().withdraw && entry.inputId) return { withdrawable: true, reason: null };
  return { withdrawable: false, reason: "该 agent 已接收这条消息，无法撤回" };
}

/** Takes the entry back: `session.withdraw` when oar holds it; an unsent one only leaves the list. */
async function takeBack(entry: QueueEntry): Promise<boolean> {
  if (entry.unsent) {
    dismissedQueueKeys.update((prev) => [...prev, entry.key]);
    return true;
  }
  if (entry.held && controls().withdraw && entry.inputId) {
    const id = currentId();
    if (!id) return false;
    try {
      const outcome = await client().session.withdraw.mutate({ sessionId: id, inputId: entry.inputId });
      if (outcome.kind === "rejected") {
        report(`withdraw rejected (${outcome.code}): ${outcome.reason}`);
        return false;
      }
      inFlightQueuedIds.update((prev) => prev.filter((item) => item !== entry.inputId));
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  }
  report(queueEntryActions(entry).reason ?? "无法撤回");
  return false;
}

/** 编辑: withdraw, then back into the composer (sending it again queues it anew). */
export async function editQueueEntry(entry: QueueEntry) {
  if (await takeBack(entry)) restoreToComposer(entry);
}

/** 撤回. */
export async function withdrawQueueEntry(entry: QueueEntry) {
  await takeBack(entry);
}

/** 立即发送: withdraw, then `session.deliver` (oar steers it into the running turn, or prompts when idle). */
export async function sendQueueEntryNow(entry: QueueEntry) {
  const id = currentId();
  if (!id) return;
  pending.set(true);
  error.set(null);
  try {
    if (!(await takeBack(entry))) return;
    await ensureOpened(id);
    const images = entry.images.map((image) => image.path);
    const result = await client().session.deliver.mutate({
      sessionId: id,
      text: entry.text,
      when: "now",
      inputId: crypto.randomUUID(),
      ...(images.length > 0 ? { images } : {}),
    });
    if (result.landed === "rejected") {
      report(`send now rejected (${result.code}): ${result.reason}`);
      restoreToComposer(entry);
    } else {
      void refreshSessions();
    }
  } catch (e) {
    report(e);
  } finally {
    pending.set(false);
  }
}
