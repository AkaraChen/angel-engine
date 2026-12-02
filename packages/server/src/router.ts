import { initTRPC } from "@trpc/server";
import { PROTOCOL_HASH } from "./protocol.gen";
import {
  deliverInput,
  handshakeInput,
  projectOpenInput,
  runtimeInput,
  sessionCreateInput,
  sessionInput,
  sessionListInput,
  sessionRef,
  sessionResumeInput,
  sessionSearchInput,
  setModelInput,
  settingKey,
  settingSetInput,
  withdrawInput,
} from "./schemas";
import type { Services } from "./services";

const t = initTRPC.context<Services>().create();

export const appRouter = t.router({
  system: t.router({
    /** The first call of a client: compares the protocol hash both sides were built with. */
    handshake: t.procedure.input(handshakeInput).query(({ input, ctx }) => ({
      ok: input.protocol === PROTOCOL_HASH,
      protocol: PROTOCOL_HASH,
      dataDir: ctx.dataDir,
    })),
  }),

  runtime: t.router({
    /** `defaultRuntimes.list()` with each runtime's `installation()`. */
    list: t.procedure.query(({ ctx }) => ctx.runtimes.list()),
    /** `sessionCapabilities(installation)`: what a session will offer, before opening one. */
    capabilities: t.procedure.input(runtimeInput).query(({ input, ctx }) => ctx.runtimes.capabilities(input.runtime)),
    /** `listModels(installation)`. */
    models: t.procedure.input(runtimeInput).query(({ input, ctx }) => ctx.runtimes.models(input.runtime)),
  }),

  project: t.router({
    list: t.procedure.query(({ ctx }) => ctx.projects.list()),
    open: t.procedure.input(projectOpenInput).mutation(({ input, ctx }) => ctx.projects.open(input.path)),
  }),

  session: t.router({
    list: t.procedure.input(sessionListInput).query(({ input, ctx }) => ctx.sessions.list(input?.projectId)),
    search: t.procedure.input(sessionSearchInput).query(({ input, ctx }) => ctx.sessions.search(input.query, input.limit)),
    create: t.procedure.input(sessionCreateInput).mutation(({ input, ctx }) => ctx.sessions.create(input)),
    resume: t.procedure.input(sessionResumeInput).mutation(({ input, ctx }) => ctx.sessions.resume(input)),
    prompt: t.procedure
      .input(sessionInput)
      .mutation(({ input, ctx }) => ctx.sessions.prompt(input.sessionId, input.text, input)),
    steer: t.procedure
      .input(sessionInput)
      .mutation(({ input, ctx }) => ctx.sessions.steer(input.sessionId, input.text, input)),
    queue: t.procedure
      .input(sessionInput)
      .mutation(({ input, ctx }) => ctx.sessions.queue(input.sessionId, input.text, input)),
    deliver: t.procedure
      .input(deliverInput)
      .mutation(({ input, ctx }) => ctx.sessions.deliver(input.sessionId, input.text, input)),
    setModel: t.procedure.input(setModelInput).mutation(({ input, ctx }) => ctx.sessions.setModel(input.sessionId, input.model)),
    withdraw: t.procedure
      .input(withdrawInput)
      .mutation(({ input, ctx }) => ctx.sessions.withdraw(input.sessionId, input.inputId)),
    abort: t.procedure.input(sessionRef).mutation(({ input, ctx }) => ctx.sessions.abort(input.sessionId)),
    /** The session's records: every `<openN>.jsonl` in order, then live ones. */
    events: t.procedure.input(sessionRef).subscription(({ input, ctx, signal }) => ctx.sessions.events(input.sessionId, signal)),
  }),

  settings: t.router({
    get: t.procedure.input(settingKey).query(({ input, ctx }) => ({ value: ctx.settings.get(input.key) ?? null })),
    set: t.procedure.input(settingSetInput).mutation(({ input, ctx }) => {
      ctx.settings.set(input.key, input.value);
      return { ok: true as const };
    }),
  }),
});

export type AppRouter = typeof appRouter;
