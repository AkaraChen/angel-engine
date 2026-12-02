/**
 * tRPC over JSONL stdio, the client half (issue #342): a `TRPCLink` built on
 * `observable`. Each operation gets an id; responses are matched to it by id;
 * unsubscribing from a running subscription sends `subscription.stop`.
 *
 * Only types come from the server package: nothing of it runs here.
 */
import { TRPCClientError, type TRPCLink } from "@trpc/client";
import type { AnyTRPCRouter } from "@trpc/server";
import { observable } from "@trpc/server/observable";
import type { ClientMessage, ServerMessage } from "@angel-engine/server";

/** A line channel: the sidecar's stdin and stdout, one JSON message per line. */
export interface LineTransport {
  /** Writes one line (without its newline). */
  send(line: string): void;
  /** Hears every line the other side writes; returns what stops listening. */
  onLine(listener: (line: string) => void): () => void;
}

function decode(line: string): ServerMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || typeof (value as { id?: unknown }).id !== "number") return null;
  return value as ServerMessage;
}

export function stdioLink<TRouter extends AnyTRPCRouter>(transport: LineTransport): TRPCLink<TRouter> {
  let nextId = 1;
  const handlers = new Map<number, (message: ServerMessage) => void>();
  transport.onLine((line) => {
    const message = decode(line);
    if (message) handlers.get(message.id)?.(message);
  });
  const write = (message: ClientMessage) => transport.send(JSON.stringify(message));

  return () =>
    ({ op }) =>
      observable((observer) => {
        const id = nextId++;
        const { type, path, input } = op;
        let settled = false;
        const settle = () => {
          settled = true;
          handlers.delete(id);
        };
        handlers.set(id, (message) => {
          if ("error" in message) {
            settle();
            observer.error(TRPCClientError.from({ error: message.error as never }));
          } else if ("done" in message) {
            settle();
            observer.next({ result: { type: "stopped" } });
            observer.complete();
          } else if (type === "subscription") {
            observer.next({ result: { type: "data", data: message.result } });
          } else {
            settle();
            observer.next({ result: { type: "data", data: message.result } });
            observer.complete();
          }
        });
        try {
          write({ id, type, path, input });
        } catch (cause) {
          settle();
          observer.error(TRPCClientError.from(cause instanceof Error ? cause : new Error(String(cause))));
        }
        if (type === "subscription") observer.next({ result: { type: "started" } });
        return () => {
          if (settled) return;
          settle();
          if (type === "subscription") write({ id, type: "subscription.stop" });
        };
      });
}
