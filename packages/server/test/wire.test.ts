import { describe, expect, test } from "bun:test";
import { initTRPC } from "@trpc/server";
import { z } from "zod";
import { serveStdio } from "../src/stdio-server.ts";
import { decodeClientLine, decodeServerLine, encodeLine, LineSplitter, type ServerMessage } from "../src/wire.ts";

describe("JSONL codec", () => {
  test("one message is one line, newlines inside strings escaped", () => {
    const line = encodeLine({ id: 1, type: "mutation", path: "session.prompt", input: { text: "a\nb\r\nc" } });
    expect(line.endsWith("\n")).toBe(true);
    expect(line.slice(0, -1).includes("\n")).toBe(false);
    expect(decodeClientLine(line.trim())).toEqual({ id: 1, type: "mutation", path: "session.prompt", input: { text: "a\nb\r\nc" } });
  });

  test("decodes the four client shapes and the stop", () => {
    for (const type of ["query", "mutation", "subscription"] as const) {
      expect(decodeClientLine(JSON.stringify({ id: 7, type, path: "a.b", input: 1 }))).toEqual({ id: 7, type, path: "a.b", input: 1 });
    }
    expect(decodeClientLine('{"id":7,"type":"subscription.stop"}')).toEqual({ id: 7, type: "subscription.stop" });
  });

  test("rejects malformed client lines", () => {
    for (const line of [
      "",
      "not json",
      "[]",
      '{"type":"query","path":"a"}',
      '{"id":"1","type":"query","path":"a"}',
      '{"id":1.5,"type":"query","path":"a"}',
      '{"id":1,"type":"delete","path":"a"}',
      '{"id":1,"type":"query"}',
      '{"id":1,"type":"query","path":""}',
    ]) {
      expect(decodeClientLine(line)).toBeNull();
    }
  });

  test("decodes the server shapes", () => {
    expect(decodeServerLine('{"id":1,"result":{"a":1}}')).toEqual({ id: 1, result: { a: 1 } });
    expect(decodeServerLine('{"id":1,"result":null}')).toEqual({ id: 1, result: null });
    expect(decodeServerLine('{"id":1,"done":true}')).toEqual({ id: 1, done: true });
    expect(decodeServerLine('{"id":1,"error":{"message":"x"}}')).toEqual({ id: 1, error: { message: "x" } });
    expect(decodeServerLine('{"id":1}')).toBeNull();
    expect(decodeServerLine("{")).toBeNull();
  });

  test("LineSplitter joins chunks and keeps the unterminated tail", () => {
    const s = new LineSplitter();
    expect(s.push('{"id":1,')).toEqual([]);
    expect(s.push('"done":true}\n{"id"')).toEqual(['{"id":1,"done":true}']);
    expect(s.push(':2,"done":true}\r\n\n')).toEqual(['{"id":2,"done":true}']);
    expect(s.tail).toBe("");
    s.push("half");
    expect(s.tail).toBe("half");
  });
});

/** A channel the test writes client lines into and serveStdio reads from. */
function channel() {
  const queue: string[] = [];
  let wake: (() => void) | undefined;
  let closed = false;
  return {
    push(line: string) {
      queue.push(line);
      wake?.();
    },
    close() {
      closed = true;
      wake?.();
    },
    async *lines() {
      while (true) {
        const line = queue.shift();
        if (line !== undefined) {
          yield line;
          continue;
        }
        if (closed) return;
        await new Promise<void>((resolve) => (wake = resolve));
        wake = undefined;
      }
    },
  };
}

describe("serveStdio", () => {
  const t = initTRPC.context<{ name: string }>().create();
  let stopped = 0;
  const router = t.router({
    hello: t.procedure.input(z.object({ who: z.string().min(1) })).query(({ input, ctx }) => `hello ${input.who} from ${ctx.name}`),
    fail: t.procedure.mutation(() => {
      throw new Error("boom");
    }),
    count: t.procedure.input(z.object({ to: z.number() })).subscription(async function* ({ input }) {
      for (let i = 1; i <= input.to; i++) yield i;
    }),
    forever: t.procedure.subscription(async function* ({ signal }) {
      try {
        let i = 0;
        while (!signal?.aborted) {
          yield i++;
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
      } finally {
        stopped++;
      }
    }),
  });

  async function run(script: (send: (line: object) => void, out: ServerMessage[], wait: (n: number) => Promise<void>) => Promise<void>) {
    const input = channel();
    const out: ServerMessage[] = [];
    const waiters: { n: number; resolve: () => void }[] = [];
    const served = serveStdio({
      router,
      ctx: { name: "srv" },
      lines: input.lines(),
      write: (line) => {
        expect(line.endsWith("\n")).toBe(true);
        out.push(decodeServerLine(line.trim())!);
        for (const w of [...waiters]) if (out.length >= w.n) w.resolve();
      },
    });
    const wait = (n: number) =>
      out.length >= n ? Promise.resolve() : new Promise<void>((resolve) => waiters.push({ n, resolve }));
    await script((line) => input.push(JSON.stringify(line)), out, wait);
    input.close();
    await served;
    return out;
  }

  test("query result, zod error, thrown error, unknown path", async () => {
    const out = await run(async (send, _out, wait) => {
      send({ id: 1, type: "query", path: "hello", input: { who: "a" } });
      await wait(1);
      send({ id: 2, type: "query", path: "hello", input: { who: "" } });
      await wait(2);
      send({ id: 3, type: "mutation", path: "fail" });
      await wait(3);
      send({ id: 4, type: "query", path: "nope" });
      await wait(4);
    });
    expect(out[0]).toEqual({ id: 1, result: "hello a from srv" });
    const shape = (m: ServerMessage | undefined) => (m && "error" in m ? (m.error as { code: number; data: { code: string } }) : null);
    expect(shape(out[1])?.data.code).toBe("BAD_REQUEST");
    expect(shape(out[2])?.data.code).toBe("INTERNAL_SERVER_ERROR");
    expect(shape(out[3])?.data.code).toBe("NOT_FOUND");
  });

  test("a subscription writes one result per item, then done", async () => {
    const out = await run(async (send, _out, wait) => {
      send({ id: 9, type: "subscription", path: "count", input: { to: 3 } });
      await wait(4);
    });
    expect(out).toEqual([
      { id: 9, result: 1 },
      { id: 9, result: 2 },
      { id: 9, result: 3 },
      { id: 9, done: true },
    ]);
  });

  test("subscription.stop aborts the generator and ends with done", async () => {
    stopped = 0;
    const out = await run(async (send, out, wait) => {
      send({ id: 5, type: "subscription", path: "forever" });
      await wait(3);
      send({ id: 5, type: "subscription.stop" });
      while (!out.some((m) => "done" in m)) await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(stopped).toBe(1);
    expect(out.at(-1)).toEqual({ id: 5, done: true });
    expect(out.filter((m) => "result" in m).length).toBeGreaterThanOrEqual(3);
  });
});
