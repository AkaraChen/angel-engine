/**
 * The app's state: signals behind functions. Pages read the accessors and
 * call the actions; the sidecar is the only source of data.
 *
 * A session's view is folded here from `session.events` with oar's own
 * `reduceSessionView` (`@angel-engine/view`'s `foldStreams`, the fold the
 * sidecar restores with), stream by stream in `(openN, seq)` order.
 */
import { signal } from "nsh";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter, SessionStreamItem } from "@angel-engine/server";
import type { ListModelsResult, SessionCapabilityDeclaration, SessionView, ViewTurn } from "@botiverse/oar/browser";
import { initialSessionView, reduceSessionView } from "@botiverse/oar/observe";
import { queueEntries, type QueueEntry } from "@angel-engine/view";
import { connect, type Client, type Connection } from "./sidecar";

type Outputs = inferRouterOutputs<AppRouter>;
export type RuntimeSummary = Outputs["runtime"]["list"][number];
export type SessionRow = Outputs["session"]["list"][number];
export type OpenedSession = Outputs["session"]["create"];

export type Status =
  | { readonly kind: "connecting" }
  | { readonly kind: "ready"; readonly dataDir: string; readonly binary: string }
  | { readonly kind: "failed"; readonly message: string };

const status = signal<Status>({ kind: "connecting" });
const runtimes = signal<RuntimeSummary[]>([]);
const runtimeId = signal<string | null>(null);
const capabilities = signal<SessionCapabilityDeclaration | null>(null);
const models = signal<ListModelsResult | null>(null);
const modelId = signal<string | null>(null);
const cwd = signal("");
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

let connection: Connection | null = null;
let unsubscribe: (() => void) | null = null;

const client = (): Client => {
  if (!connection) throw new Error("not connected");
  return connection.client;
};

function report(e: unknown) {
  error.set(e instanceof Error ? e.message : String(e));
}

// --- reads -------------------------------------------------------------------

export const appStatus = () => status();
export const runtimeList = () => runtimes();
export const selectedRuntime = () => runtimeId();
export const runtimeCapabilities = () => capabilities();
export const modelList = () => models();
export const selectedModel = () => modelId();
export const workingDirectory = () => cwd();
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

/** The queue: oar's adapter queue × each input's state, nothing stored. */
export const queue = (): QueueEntry[] => queueEntries(view(), liveStream());

// --- startup -----------------------------------------------------------------

/** Starts the sidecar and loads what the UI shows first. */
export async function start(args: string[] = []) {
  try {
    connection = await connect(args);
    void connection.closed.then((message) => status.set({ kind: "failed", message: `sidecar exited: ${message}` }));
    status.set({ kind: "ready", dataDir: connection.dataDir, binary: connection.sidecar.binary });
    const [list, lastRuntime, lastCwd] = await Promise.all([
      connection.client.runtime.list.query(),
      connection.client.settings.get.query({ key: "lastRuntime" }),
      connection.client.settings.get.query({ key: "lastCwd" }),
    ]);
    runtimes.set(list);
    if (typeof lastCwd.value === "string") cwd.set(lastCwd.value);
    await refreshSessions();
    const preferred = typeof lastRuntime.value === "string" ? lastRuntime.value : null;
    const available = list.filter((r) => r.installation.kind === "available");
    const initial = available.find((r) => r.id === preferred) ?? available[0];
    // Only when the user has not chosen one meanwhile.
    if (initial && runtimeId() === null) await selectRuntime(initial.id);
  } catch (e) {
    status.set({ kind: "failed", message: e instanceof Error ? e.message : String(e) });
  }
}

export function stop() {
  unsubscribe?.();
  connection?.sidecar.stop();
}

export async function refreshSessions() {
  sessions.set(await client().session.list.query());
}

// --- agent and model ---------------------------------------------------------

export async function selectRuntime(id: string) {
  runtimeId.set(id);
  capabilities.set(null);
  models.set(null);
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

export function setWorkingDirectory(path: string) {
  cwd.set(path);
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

/** Shows session `id`: its records from disk, then live ones. */
export async function openSession(id: string, openedNow: OpenedSession | null = null) {
  unsubscribe?.();
  buffer = [];
  currentId.set(id);
  view.set(initialSessionView());
  synced.set(false);
  liveStream.set(null);
  diffs.set({});
  opened.set(openedNow);
  sessionCaps.set(null);
  error.set(null);
  const subscription = client().session.events.subscribe(
    { sessionId: id },
    {
      onData: (item) => onItem(item as SessionStreamItem),
      onError: (e) => report(e),
    },
  );
  unsubscribe = () => subscription.unsubscribe();
  const row = sessions().find((s) => s.id === id);
  if (row && !openedNow) {
    sessionCaps.set(await client().runtime.capabilities.query({ runtime: row.runtime }).catch(() => null));
  }
}

/** A new session with the selected agent, model and folder. */
export async function newSession(): Promise<string | null> {
  const runtime = runtimeId();
  const folder = cwd().trim();
  if (!runtime) return (report("choose an agent first"), null);
  if (!folder.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(folder)) return (report("enter the absolute path of a folder"), null);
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
  try {
    let id = currentId();
    if (!id) id = await newSession();
    if (!id) return;
    await ensureOpened(id);
    const input = { sessionId: id, text, ...(images.length > 0 ? { images } : {}) };
    const outcome =
      kind === "steer"
        ? await client().session.steer.mutate(input)
        : kind === "queue"
          ? await client().session.queue.mutate({ ...input, inputId: crypto.randomUUID() })
          : await client().session.prompt.mutate(input);
    if (outcome.kind === "rejected") {
      report(`${kind} rejected (${outcome.code}): ${outcome.reason}`);
      return;
    }
    draft.set("");
    attachments.set([]);
    void refreshSessions();
  } catch (e) {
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
    if (outcome.kind === "rejected") report(`withdraw rejected (${outcome.code}): ${outcome.reason}`);
  } catch (e) {
    report(e);
  }
}

/** Puts an unsent input back into the composer: the user decides whether to send it again. */
export function restoreToComposer(entry: QueueEntry) {
  draft.set(entry.text);
  attachments.set(entry.images.map((image) => image.path));
}
