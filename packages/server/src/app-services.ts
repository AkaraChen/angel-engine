import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  eventsOf,
  installedSessionCapabilities,
  type ControlOutcome,
  type InputImage,
  type InstallationSnapshot,
  type RawEvent,
  type Runtime,
  type RuntimeRegistry,
  type Session,
} from "@botiverse/oar";
import { TRPCError } from "@trpc/server";
import type {
  DeliverOutcome,
  InputOptions,
  OpenedSession,
  RuntimeSummary,
  Services,
  SessionRow,
  SessionSearchHit,
  SessionStreamItem,
} from "./services";
import { AttachmentStore } from "./store/attachments";
import { AppDb } from "./store/db";
import { SessionJournal, type JournalWriter } from "./store/journal";

export interface AppServicesOptions {
  readonly dataDir: string;
  readonly registry: RuntimeRegistry;
  /** Records the process keeps in memory per session; the full history is on disk. */
  readonly retainedBytes?: number;
  readonly log?: (message: string) => void;
}

interface LiveSession {
  readonly id: string;
  readonly session: Session;
  readonly cwd: string;
  readonly openN: number;
  readonly writer: JournalWriter;
  unsubscribe: () => void;
  /** The text of the first input seen in this open, for a title. */
  firstInput?: string;
}

type Listener = (item: SessionStreamItem) => void;

const MAX_DIFF_BYTES = 256 * 1024;

function notFound(what: string): never {
  throw new TRPCError({ code: "NOT_FOUND", message: what });
}

/** `git diff` of `cwd` (tracked changes); `null` outside a work tree or on failure. */
function gitDiff(cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-c", "core.quotepath=off", "diff", "--no-color", "--no-ext-diff"],
      { cwd, maxBuffer: 8 * MAX_DIFF_BYTES, timeout: 10_000 },
      (error, stdout) => {
        if (error) return resolve(null);
        resolve(stdout.length > MAX_DIFF_BYTES ? `${stdout.slice(0, MAX_DIFF_BYTES)}\n… (diff truncated)\n` : stdout);
      },
    );
  });
}

function inputTextOf(record: RawEvent): string | undefined {
  if (record.kind !== "request") return undefined;
  const body = record.body as { kind?: string; input?: unknown };
  if ((body.kind === "prompt" || body.kind === "queue" || body.kind === "steer") && typeof body.input === "string") {
    return body.input;
  }
  return undefined;
}

function rootTurnEnded(record: RawEvent): boolean {
  if (record.kind !== "frame" || record.agentPath.length > 0) return false;
  return eventsOf(record).some((event) => event.kind === "turn_ended");
}

/** A line of `text` around `at`, for a search hit. */
export function snippetAround(text: string, at: number, length: number, radius = 40): string {
  const flat = text.replace(/\s+/g, " ");
  // Whitespace runs collapse: find the match again in the flattened text.
  const needle = text.slice(at, at + length).replace(/\s+/g, " ").toLowerCase();
  const index = Math.max(0, flat.toLowerCase().indexOf(needle));
  const start = Math.max(0, index - radius);
  const end = Math.min(flat.length, index + needle.length + radius);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`;
}

export function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
}

/** The services the router calls, over `<dataDir>` and an oar runtime registry. */
export class AppServices implements Services {
  readonly dataDir: string;
  readonly #db: AppDb;
  readonly #attachments: AttachmentStore;
  readonly #registry: RuntimeRegistry;
  readonly #retainedBytes: number;
  readonly #log: (message: string) => void;
  readonly #installations = new Map<string, Promise<InstallationSnapshot>>();
  readonly #live = new Map<string, LiveSession>();
  readonly #opening = new Map<string, Promise<LiveSession>>();
  readonly #listeners = new Map<string, Set<Listener>>();

  constructor(options: AppServicesOptions) {
    this.dataDir = options.dataDir;
    mkdirSync(join(this.dataDir, "sessions"), { recursive: true });
    this.#db = new AppDb(join(this.dataDir, "app.db"));
    this.#attachments = new AttachmentStore(join(this.dataDir, "attachments"));
    this.#registry = options.registry;
    this.#retainedBytes = options.retainedBytes ?? 8 * 1024 * 1024;
    this.#log = options.log ?? (() => {});
  }

  // --- runtimes ---------------------------------------------------------------

  #runtime(id: string): Runtime {
    return this.#registry.get(id) ?? notFound(`no runtime ${id}`);
  }

  #installation(runtime: Runtime, refresh = false): Promise<InstallationSnapshot> {
    let probe = refresh ? undefined : this.#installations.get(runtime.id);
    if (!probe) {
      probe = runtime.installation
        ? runtime.installation().catch(
            (error: unknown): InstallationSnapshot => ({
              kind: "unsupported",
              code: "unsupported_host",
              reason: error instanceof Error ? error.message : String(error),
            }),
          )
        : Promise.resolve<InstallationSnapshot>({ kind: "not_found" });
      this.#installations.set(runtime.id, probe);
    }
    return probe;
  }

  async #available(runtime: Runtime) {
    const installation = await this.#installation(runtime);
    if (installation.kind !== "available") {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: `${runtime.id} is not available (${installation.kind}${"reason" in installation ? `: ${installation.reason}` : ""})`,
      });
    }
    return installation;
  }

  readonly runtimes: Services["runtimes"] = {
    list: async (): Promise<RuntimeSummary[]> =>
      Promise.all(
        this.#registry.list().map(async (runtime) => ({
          id: runtime.id,
          brand: runtime.brand,
          installation: await this.#installation(runtime, true),
        })),
      ),
    capabilities: async (id) => {
      const runtime = this.#runtime(id);
      const installation = await this.#installation(runtime);
      return installation.kind === "available" ? installedSessionCapabilities(runtime, installation) : null;
    },
    models: async (id) => {
      const runtime = this.#runtime(id);
      const installation = await this.#installation(runtime);
      if (installation.kind !== "available") {
        return { kind: "unsupported", reason: `${id} is not available (${installation.kind})` };
      }
      if (!runtime.listModels) return { kind: "unsupported", reason: `${id} does not list its models` };
      return runtime.listModels(installation, { timeoutMs: 30_000 });
    },
  };

  // --- projects ---------------------------------------------------------------

  readonly projects: Services["projects"] = {
    list: () => this.#db.listProjects(),
    open: (path) => {
      if (!existsSync(path)) throw new TRPCError({ code: "BAD_REQUEST", message: `${path} does not exist` });
      return this.#db.openProject(path);
    },
  };

  // --- settings ---------------------------------------------------------------

  readonly settings: Services["settings"] = {
    get: (key) => this.#db.getSetting(key),
    set: (key, value) => this.#db.setSetting(key, value),
  };

  // --- sessions ---------------------------------------------------------------

  journal(sessionId: string): SessionJournal {
    return new SessionJournal(join(this.dataDir, "sessions", sessionId));
  }

  #emit(sessionId: string, item: SessionStreamItem) {
    for (const listener of this.#listeners.get(sessionId) ?? []) listener(item);
  }

  #opened(live: LiveSession): OpenedSession {
    const session = this.#db.session(live.id) ?? notFound(`no session ${live.id}`);
    return {
      session,
      cwd: live.cwd,
      capabilities: live.session.capabilities,
      controls: { steer: typeof live.session.steer === "function", withdraw: typeof live.session.withdraw === "function" },
    };
  }

  /** Starts writing an opened oar session's records to `<openN>.jsonl` and fanning them out. */
  #attach(id: string, session: Session, cwd: string, openN: number): LiveSession {
    const streamId = String(openN);
    const live: LiveSession = {
      id,
      session,
      cwd,
      openN,
      writer: this.journal(id).writer(openN),
      unsubscribe: () => {},
    };
    this.#live.set(id, live);
    live.unsubscribe = session.rawEvents(
      (record) => {
        live.writer.append(record);
        this.#emit(id, { kind: "record", streamId, record });
        live.firstInput ??= inputTextOf(record);
        if (rootTurnEnded(record)) this.#turnEnded(live, record.seq);
        if (record.kind === "frame" && eventsOf(record).some((event) => event.kind === "exited" && event.agentPath.length === 0)) {
          this.#release(id);
        }
      },
      // From the start: the records of the open itself are stored too.
      { sessionId: session.id, afterSeq: -1 },
    );
    return live;
  }

  #turnEnded(live: LiveSession, seq: number) {
    const row = this.#db.session(live.id);
    if (row) {
      this.#db.updateSession(live.id, {
        updatedAt: Date.now(),
        ...(row.title === null && live.firstInput ? { title: titleFrom(live.firstInput) } : {}),
      });
    }
    // Each runtime's edit tool takes other arguments: the diff of the working
    // tree after the turn is the fallback every edit card can show.
    void gitDiff(live.cwd).then((diff) => {
      if (diff !== null) this.#emit(live.id, { kind: "git_diff", streamId: String(live.openN), afterSeq: seq, diff });
    });
  }

  #release(id: string) {
    const live = this.#live.get(id);
    if (!live) return;
    this.#live.delete(id);
    live.unsubscribe();
  }

  async #open(row: SessionRow, model: string | undefined): Promise<LiveSession> {
    const project = this.#db.project(row.projectId) ?? notFound(`no project ${row.projectId}`);
    const runtime = this.#runtime(row.runtime);
    const installation = await this.#available(runtime);
    const effectiveModel = model ?? row.model ?? undefined;
    const session = await runtime.session(installation, {
      cwd: project.path,
      retainedBytes: this.#retainedBytes,
      ...(effectiveModel ? { model: effectiveModel } : {}),
      ...(row.nativeSessionId ? { resume: row.nativeSessionId } : {}),
    });
    const openN = row.opens;
    this.#db.updateSession(row.id, {
      opens: openN + 1,
      nativeSessionId: session.id,
      model: effectiveModel ?? null,
      updatedAt: Date.now(),
    });
    return this.#attach(row.id, session, project.path, openN);
  }

  /** The live session of `id`, resumed when this process has not opened it yet. */
  async #ensureLive(id: string, model?: string): Promise<LiveSession> {
    const live = this.#live.get(id);
    if (live) return live;
    let opening = this.#opening.get(id);
    if (!opening) {
      const row = this.#db.session(id) ?? notFound(`no session ${id}`);
      opening = this.#open(row, model).finally(() => this.#opening.delete(id));
      this.#opening.set(id, opening);
    }
    return opening;
  }

  #images(paths: readonly string[] | undefined): InputImage[] | undefined {
    if (!paths || paths.length === 0) return undefined;
    return paths.map((path) => {
      if (!existsSync(path)) throw new TRPCError({ code: "BAD_REQUEST", message: `${path} does not exist` });
      const stored = this.#attachments.import(path);
      return stored.mediaType ? { path: stored.path, mediaType: stored.mediaType } : { path: stored.path };
    });
  }

  #inputOptions(options: InputOptions) {
    const images = this.#images(options.images);
    return { ...(images ? { images } : {}), ...(options.inputId ? { inputId: options.inputId } : {}) };
  }

  readonly sessions: Services["sessions"] = {
    list: (projectId) => this.#db.listSessions(projectId),

    search: (query, limit = 30) => this.#search(query, limit),

    create: async ({ runtime: runtimeId, cwd, model }) => {
      if (!existsSync(cwd)) throw new TRPCError({ code: "BAD_REQUEST", message: `${cwd} does not exist` });
      const runtime = this.#runtime(runtimeId);
      const installation = await this.#available(runtime);
      const project = this.#db.openProject(cwd);
      const session = await runtime.session(installation, {
        cwd,
        retainedBytes: this.#retainedBytes,
        ...(model ? { model } : {}),
      });
      const now = Date.now();
      const id = crypto.randomUUID();
      this.#db.insertSession({
        id,
        projectId: project.id,
        runtime: runtimeId,
        model: model ?? null,
        nativeSessionId: session.id,
        title: null,
        opens: 1,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
      });
      return this.#opened(this.#attach(id, session, cwd, 0));
    },

    resume: async ({ sessionId, model }) => this.#opened(await this.#ensureLive(sessionId, model)),

    prompt: async (id, text, options) => {
      const live = await this.#ensureLive(id);
      return live.session.prompt(text, this.#inputOptions(options));
    },

    steer: async (id, text, options) => {
      const live = await this.#ensureLive(id);
      if (!live.session.steer) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "this session cannot steer" });
      }
      return live.session.steer(text, this.#inputOptions(options));
    },

    queue: async (id, text, options) => {
      const live = await this.#ensureLive(id);
      return live.session.queue(text, this.#inputOptions(options));
    },

    deliver: async (id, text, options): Promise<DeliverOutcome> => {
      const live = await this.#ensureLive(id);
      const result = await live.session.deliver(text, {
        ...this.#inputOptions(options),
        ...(options.when ? { when: options.when } : {}),
      });
      return result.landed === "rejected"
        ? { landed: "rejected", inputId: result.inputId, code: result.code, reason: result.reason }
        : { landed: result.landed, inputId: result.inputId };
    },

    setModel: async (id, model) => {
      const row = this.#db.session(id) ?? notFound(`no session ${id}`);
      const live = this.#live.get(id);
      if (live) {
        if (live.session.status().value.kind === "running") {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "a turn is running: switch the model after it ends" });
        }
        // Disposed while still attached: its release/exit records land in this open's journal.
        await live.session.dispose();
        this.#release(id);
      }
      this.#db.updateSession(row.id, { model });
      return this.#opened(await this.#ensureLive(id, model ?? undefined));
    },

    withdraw: async (id, inputId): Promise<ControlOutcome> => {
      const live = this.#live.get(id) ?? notFound(`session ${id} is not open`);
      if (!live.session.withdraw) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "this session cannot withdraw queued input" });
      }
      return live.session.withdraw(inputId);
    },

    abort: async (id) => {
      const live = this.#live.get(id) ?? notFound(`session ${id} is not open`);
      return live.session.abort();
    },

    events: (id, signal) => this.#events(id, signal),
  };

  #search(query: string, limit: number): SessionSearchHit[] {
    const q = query.trim().toLowerCase();
    const rows = this.#db.listSessions();
    if (!q) return rows.slice(0, limit).map((session) => ({ session, match: "title", snippet: null }));
    const projects = new Map(this.#db.listProjects().map((p) => [p.id, p]));
    const hits: SessionSearchHit[] = [];
    for (const session of rows) {
      if (hits.length >= limit) break;
      const project = projects.get(session.projectId);
      if ((session.title ?? "").toLowerCase().includes(q)) {
        hits.push({ session, match: "title", snippet: null });
      } else if (project && `${project.name} ${project.path}`.toLowerCase().includes(q)) {
        hits.push({ session, match: "project", snippet: null });
      } else if (`${session.runtime} ${session.model ?? ""}`.toLowerCase().includes(q)) {
        hits.push({ session, match: "runtime", snippet: null });
      } else {
        const snippet = this.#searchInputs(session.id, q);
        if (snippet !== null) hits.push({ session, match: "content", snippet });
      }
    }
    return hits;
  }

  /** The first input sent in session `id` that contains `q`, as a snippet. */
  #searchInputs(id: string, q: string): string | null {
    const journal = this.journal(id);
    for (const openN of journal.opens()) {
      for (const record of journal.read(openN)) {
        const text = inputTextOf(record);
        if (text === undefined) continue;
        const at = text.toLowerCase().indexOf(q);
        if (at >= 0) return snippetAround(text, at, q.length);
      }
    }
    return null;
  }

  async *#events(id: string, signal: AbortSignal | undefined): AsyncGenerator<SessionStreamItem, void, undefined> {
    if (!this.#db.session(id)) notFound(`no session ${id}`);
    const pending: SessionStreamItem[] = [];
    let wake: (() => void) | undefined;
    const listener: Listener = (item) => {
      pending.push(item);
      wake?.();
    };
    // Reading the disk and subscribing happen in one synchronous step: records
    // are appended synchronously as oar delivers them, so nothing falls
    // between what was read and what the listener gets.
    const history = this.journal(id).readAll();
    let listeners = this.#listeners.get(id);
    if (!listeners) this.#listeners.set(id, (listeners = new Set()));
    listeners.add(listener);
    const onAbort = () => wake?.();
    signal?.addEventListener("abort", onAbort);
    try {
      for (const { streamId, record } of history) yield { kind: "record", streamId, record };
      yield { kind: "synced", live: this.#live.has(id) };
      while (!signal?.aborted) {
        const item = pending.shift();
        if (item) {
          yield item;
          continue;
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = undefined;
      }
    } finally {
      signal?.removeEventListener("abort", onAbort);
      listeners.delete(listener);
      if (listeners.size === 0) this.#listeners.delete(id);
    }
  }

  /** Disposes every open oar session (their runtime processes end) and closes the database. */
  async dispose() {
    const live = [...this.#live.values()];
    this.#live.clear();
    await Promise.allSettled(
      live.map(async (entry) => {
        entry.unsubscribe();
        await entry.session.dispose();
      }),
    );
    this.#db.close();
  }
}
