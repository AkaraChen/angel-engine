/**
 * What the router calls. Only types here, and only oar's own types for what
 * oar returns: the router's types (and so the app's) carry no Bun or Node
 * types, and nothing of oar is copied by hand.
 */
import type {
  ControlOutcome,
  InstallationSnapshot,
  ListModelsResult,
  RawEvent,
  RuntimeBrand,
  SessionCapabilities,
  SessionCapabilityDeclaration,
} from "@botiverse/oar/browser";

/** A row of `projects`: a working directory, the cwd of its sessions. */
export interface ProjectRow {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly createdAt: number;
  readonly lastOpenedAt: number;
}

/** A row of `sessions`. */
export interface SessionRow {
  readonly id: string;
  readonly projectId: string;
  readonly runtime: string;
  readonly model: string | null;
  /** `RecordEnvelope.sessionId`, what `runtime.session({ resume })` takes. */
  readonly nativeSessionId: string | null;
  readonly title: string | null;
  /** How many `<openN>.jsonl` files the session has. */
  readonly opens: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly archivedAt: number | null;
}

export interface RuntimeSummary {
  readonly id: string;
  readonly brand: RuntimeBrand;
  readonly installation: InstallationSnapshot;
}

/** A session opened in this process (created or resumed). */
export interface OpenedSession {
  readonly session: SessionRow;
  readonly cwd: string;
  /** The opened oar session's own capabilities (`queue.durable`, `images`, …). */
  readonly capabilities: SessionCapabilities;
  /** Which optional controls the oar session has: the UI offers them by these, never by runtime name. */
  readonly controls: { readonly steer: boolean; readonly withdraw: boolean };
}

/** One item of `session.events`. */
export type SessionStreamItem =
  /** An oar RawEvent of stream `streamId` (`"<openN>"`), from disk first, then live. */
  | { readonly kind: "record"; readonly streamId: string; readonly record: RawEvent }
  /** Everything on disk has been sent; what follows is live. */
  | { readonly kind: "synced"; readonly live: boolean }
  /** `git diff` in the session's cwd after a turn ended (live only, not stored). */
  | { readonly kind: "git_diff"; readonly streamId: string; readonly afterSeq: number; readonly diff: string };

/** Where `session.deliver` put an input (oar's `DeliverResult`, without the raw control record). */
export type DeliverOutcome =
  | { readonly landed: "prompted" | "steered" | "queued"; readonly inputId: string }
  | { readonly landed: "rejected"; readonly inputId: string; readonly code: string; readonly reason: string };

/** One hit of `session.search`: what matched, and a snippet of the matching input when it was the conversation. */
export interface SessionSearchHit {
  readonly session: SessionRow;
  readonly match: "title" | "project" | "runtime" | "content";
  readonly snippet: string | null;
}

export interface InputOptions {
  readonly images?: readonly string[];
  readonly inputId?: string;
}

export interface Services {
  readonly dataDir: string;
  readonly runtimes: {
    list(): Promise<RuntimeSummary[]>;
    capabilities(runtime: string): Promise<SessionCapabilityDeclaration | null>;
    models(runtime: string): Promise<ListModelsResult>;
  };
  readonly projects: {
    list(): ProjectRow[];
    open(path: string): ProjectRow;
  };
  readonly sessions: {
    list(projectId?: string): SessionRow[];
    /** Sessions whose title, project, runtime/model or sent inputs contain `query` (case-insensitive). */
    search(query: string, limit?: number): SessionSearchHit[];
    create(input: { runtime: string; cwd: string; model?: string }): Promise<OpenedSession>;
    resume(input: { sessionId: string; model?: string }): Promise<OpenedSession>;
    prompt(sessionId: string, text: string, options: InputOptions): Promise<ControlOutcome>;
    steer(sessionId: string, text: string, options: InputOptions): Promise<ControlOutcome>;
    queue(sessionId: string, text: string, options: InputOptions): Promise<ControlOutcome>;
    /** `Session.deliver`: prompt when idle, steer (or queue) while a turn runs; "send now" of a withdrawn queued input. */
    deliver(sessionId: string, text: string, options: InputOptions & { when?: "now" | "after_turn" | "when_idle" }): Promise<DeliverOutcome>;
    withdraw(sessionId: string, inputId: string): Promise<ControlOutcome>;
    /** Reopens an idle session on `model` (`null`: the runtime's default), resuming its native session. */
    setModel(sessionId: string, model: string | null): Promise<OpenedSession>;
    abort(sessionId: string): Promise<ControlOutcome>;
    events(sessionId: string, signal: AbortSignal | undefined): AsyncGenerator<SessionStreamItem, void, undefined>;
  };
  readonly settings: {
    get(key: string): unknown;
    set(key: string, value: unknown): void;
  };
}
