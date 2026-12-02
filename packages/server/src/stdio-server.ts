import {
  callTRPCProcedure,
  getErrorShape,
  getTRPCErrorFromUnknown,
  TRPCError,
  type AnyTRPCRouter,
  type inferRouterContext,
} from "@trpc/server";
import { decodeClientLine, encodeLine, type ProcedureKind, type ServerMessage } from "./wire.ts";

export interface ServeStdioOptions<TRouter extends AnyTRPCRouter> {
  readonly router: TRouter;
  readonly ctx: inferRouterContext<TRouter>;
  /** Lines read from the client (stdin), without their newline. */
  readonly lines: AsyncIterable<string>;
  /** Writes one encoded line (with its newline) to the client (stdout). */
  readonly write: (line: string) => void;
  /** Reports a line that is not a valid client message (to stderr). */
  readonly onInvalidLine?: (line: string) => void;
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return typeof value === "object" && value !== null && Symbol.asyncIterator in value;
}

/**
 * Serves `router` over JSONL: each request line is handed to tRPC's own
 * `callTRPCProcedure` (input parsing, middlewares, zod validation all stay
 * tRPC's); a subscription is an async generator whose items are written back
 * one line each. `subscription.stop` aborts that call's AbortController.
 *
 * Resolves when `lines` ends (stdin closed), after aborting what still runs.
 */
export async function serveStdio<TRouter extends AnyTRPCRouter>(options: ServeStdioOptions<TRouter>): Promise<void> {
  const { router, ctx, write } = options;
  const running = new Map<number, AbortController>();
  const send = (message: ServerMessage) => write(encodeLine(message));

  const errorShape = (cause: unknown, type: ProcedureKind | "unknown", path: string | undefined, input: unknown) =>
    getErrorShape({
      config: router._def._config,
      error: getTRPCErrorFromUnknown(cause),
      type,
      path,
      input,
      ctx,
    });

  async function handle(id: number, type: ProcedureKind, path: string, input: unknown) {
    const controller = new AbortController();
    running.set(id, controller);
    try {
      const result: unknown = await callTRPCProcedure({
        router,
        path,
        type,
        getRawInput: async () => input,
        ctx,
        signal: controller.signal,
        batchIndex: 0,
      });
      if (type !== "subscription") {
        send({ id, result: result ?? null });
        return;
      }
      if (!isAsyncIterable(result)) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `${path} did not return an async iterable` });
      }
      const iterator = result[Symbol.asyncIterator]();
      // A stop must end a generator that is waiting for its next item too:
      // racing the abort against `next()` and then calling `return()` runs its
      // `finally` blocks.
      const aborted = new Promise<"aborted">((resolve) => {
        if (controller.signal.aborted) resolve("aborted");
        controller.signal.addEventListener("abort", () => resolve("aborted"), { once: true });
      });
      try {
        while (true) {
          const next = await Promise.race([iterator.next(), aborted]);
          if (next === "aborted" || next.done) break;
          send({ id, result: next.value ?? null });
        }
      } finally {
        await iterator.return?.();
      }
      send({ id, done: true });
    } catch (cause) {
      send({ id, error: errorShape(cause, type, path, input) });
    } finally {
      running.delete(id);
    }
  }

  const inflight = new Set<Promise<void>>();
  for await (const line of options.lines) {
    const message = decodeClientLine(line);
    if (!message) {
      options.onInvalidLine?.(line);
      continue;
    }
    if (message.type === "subscription.stop") {
      running.get(message.id)?.abort();
      continue;
    }
    if (running.has(message.id)) {
      send({
        id: message.id,
        error: errorShape(
          new TRPCError({ code: "BAD_REQUEST", message: `request id ${message.id} is already running` }),
          message.type,
          message.path,
          message.input,
        ),
      });
      continue;
    }
    const task = handle(message.id, message.type, message.path, message.input);
    inflight.add(task);
    void task.finally(() => inflight.delete(task));
  }
  for (const controller of running.values()) controller.abort();
  await Promise.allSettled([...inflight]);
}
