/**
 * JSONL wire format of tRPC over stdio (issue #342). One JSON object per line.
 *
 *   client → server
 *     { "id": 1, "type": "query" | "mutation" | "subscription", "path": "session.prompt", "input": { ... } }
 *     { "id": 1, "type": "subscription.stop" }
 *   server → client
 *     { "id": 1, "result": ... }      query/mutation result; one per item of a subscription
 *     { "id": 1, "done": true }       the subscription ended
 *     { "id": 1, "error": { ... } }   getErrorShape(getTRPCErrorFromUnknown(e))
 *
 * This module is pure (no Bun / Node APIs) so the app can `import type` it.
 */

export type ProcedureKind = "query" | "mutation" | "subscription";

export type ClientMessage =
  | { readonly id: number; readonly type: ProcedureKind; readonly path: string; readonly input?: unknown }
  | { readonly id: number; readonly type: "subscription.stop" };

export type ServerMessage =
  | { readonly id: number; readonly result: unknown }
  | { readonly id: number; readonly done: true }
  | { readonly id: number; readonly error: unknown };

/** Encodes one message as one line (with the trailing newline). */
export function encodeLine(message: ClientMessage | ServerMessage): string {
  // JSON.stringify never emits a raw newline (it escapes "\n" inside strings),
  // so one message is always exactly one line.
  return `${JSON.stringify(message)}\n`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const PROCEDURE_KINDS: readonly string[] = ["query", "mutation", "subscription"];

/** Parses one line from the client; `null` when it is not a valid client message. */
export function decodeClientLine(line: string): ClientMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(value) || typeof value.id !== "number" || !Number.isInteger(value.id)) return null;
  if (value.type === "subscription.stop") return { id: value.id, type: "subscription.stop" };
  if (typeof value.type !== "string" || !PROCEDURE_KINDS.includes(value.type)) return null;
  if (typeof value.path !== "string" || value.path.length === 0) return null;
  return { id: value.id, type: value.type as ProcedureKind, path: value.path, input: value.input };
}

/** Parses one line from the server; `null` when it is not a valid server message. */
export function decodeServerLine(line: string): ServerMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(value) || typeof value.id !== "number") return null;
  if ("error" in value) return { id: value.id, error: value.error };
  if (value.done === true) return { id: value.id, done: true };
  if ("result" in value) return { id: value.id, result: value.result };
  return null;
}

/**
 * Splits a byte/character stream into complete lines. Feed chunks with
 * `push`; complete lines are returned, the unterminated tail is kept until
 * the next chunk.
 */
export class LineSplitter {
  #tail = "";

  push(chunk: string): string[] {
    const text = this.#tail + chunk;
    const parts = text.split("\n");
    this.#tail = parts.pop() ?? "";
    return parts.map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line)).filter((line) => line.length > 0);
  }

  /** What is left after the stream ended (an unterminated last line). */
  get tail(): string {
    return this.#tail;
  }
}
