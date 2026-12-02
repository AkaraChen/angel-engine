/**
 * Contract test: starts the binary `bun build --compile` made
 * (`dist/angel-server`, rebuilt here first) and calls every procedure through
 * the app's own client link (`apps/desktop/src/trpc/stdio-link.ts`) and
 * `@trpc/client`, over the process's real stdin/stdout. Nothing here calls the
 * router in memory.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createTRPCClient, TRPCClientError } from "@trpc/client";
import type { AppRouter, SessionStreamItem } from "../src/app-router.ts";
import { PROTOCOL_HASH as APP_PROTOCOL } from "../../../apps/desktop/src/protocol.gen.ts";
import { stdioLink, type LineTransport } from "../../../apps/desktop/src/trpc/stdio-link.ts";
import { LineSplitter } from "../src/wire.ts";
import { tempDir } from "./helpers.ts";

const root = join(import.meta.dir, "..");
const binary = join(root, "dist", process.platform === "win32" ? "angel-server.exe" : "angel-server");
// A 1x1 PNG.
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

interface Sidecar {
  proc: ReturnType<typeof Bun.spawn>;
  client: ReturnType<typeof createTRPCClient<AppRouter>>;
  sent: string[];
  received: string[];
  stderr: () => Promise<string>;
}

function startSidecar(dataDir: string): Sidecar {
  const proc = Bun.spawn([binary, "--data-dir", dataDir, "--scripted-runtime"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  const sent: string[] = [];
  const received: string[] = [];
  const listeners = new Set<(line: string) => void>();
  void (async () => {
    const splitter = new LineSplitter();
    const decoder = new TextDecoder();
    for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
      for (const line of splitter.push(decoder.decode(chunk, { stream: true }))) {
        received.push(line);
        for (const listener of listeners) listener(line);
      }
    }
  })();
  const transport: LineTransport = {
    send(line) {
      sent.push(line);
      (proc.stdin as import("bun").FileSink).write(`${line}\n`);
      (proc.stdin as import("bun").FileSink).flush();
    },
    onLine(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const client = createTRPCClient<AppRouter>({ links: [stdioLink<AppRouter>(transport)] });
  return { proc, client, sent, received, stderr: () => new Response(proc.stderr as ReadableStream).text() };
}

async function until<T>(read: () => T | undefined | false, ms = 15_000): Promise<T> {
  const deadline = Date.now() + ms;
  while (true) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const eventKinds = (item: SessionStreamItem) =>
  item.kind === "record" && item.record.kind === "frame" ? item.record.body.events.map((e) => e.kind) : [];

let dataDir: string;
let cwd: string;
let sidecar: Sidecar;

beforeAll(async () => {
  const build = Bun.spawnSync(["bun", "run", "build"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (build.exitCode !== 0) throw new Error(`build failed:\n${build.stderr.toString()}`);
  expect(statSync(binary).mtimeMs).toBeGreaterThan(Date.now() - 120_000);

  dataDir = tempDir("contract-data");
  cwd = tempDir("contract-cwd");
  // A git work tree with a tracked file changed: the turn's `git diff` shows it.
  writeFileSync(join(cwd, "README.md"), "one\n");
  for (const args of [["init", "-q"], ["add", "."], ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "init"]]) {
    Bun.spawnSync(["git", ...args], { cwd });
  }
  writeFileSync(join(cwd, "README.md"), "one\ntwo\n");
  writeFileSync(join(cwd, "pixel.png"), PNG);
  sidecar = startSidecar(dataDir);
}, 120_000);

afterAll(() => {
  sidecar?.proc.kill();
});

describe("compiled sidecar over stdio", () => {
  test("the binary is a compiled executable, not a script", () => {
    const head = new Uint8Array(require("node:fs").readFileSync(binary).subarray(0, 4));
    expect(head[0] === 0x7f && head[1] === 0x45 /* ELF */ || head[0] === 0xcf || head[0] === 0x4d).toBe(true);
    expect(sidecar.proc.pid).toBeGreaterThan(0);
  });

  test("system.handshake: the app's protocol hash matches, another does not", async () => {
    const ok = await sidecar.client.system.handshake.query({ protocol: APP_PROTOCOL });
    expect(ok).toEqual({ ok: true, protocol: APP_PROTOCOL, dataDir });
    const other = await sidecar.client.system.handshake.query({ protocol: "0000000000000000" });
    expect(other.ok).toBe(false);
  });

  test("runtime.list / capabilities / models", async () => {
    const runtimes = await sidecar.client.runtime.list.query();
    const ids = runtimes.map((r) => r.id);
    expect(ids).toContain("claude");
    expect(ids).toContain("scripted");
    expect(runtimes.find((r) => r.id === "scripted")?.installation.kind).toBe("available");
    const caps = await sidecar.client.runtime.capabilities.query({ runtime: "scripted" });
    expect(caps?.steer).toBe(true);
    expect(caps?.images).toBe(true);
    const models = await sidecar.client.runtime.models.query({ runtime: "scripted" });
    expect(models.kind).toBe("unsupported");
    const missing = await sidecar.client.runtime.capabilities.query({ runtime: "nope" }).catch((e: unknown) => e);
    expect((missing as TRPCClientError<AppRouter>).data?.code).toBe("NOT_FOUND");
  });

  test("project.open / project.list, settings.set / settings.get", async () => {
    const project = await sidecar.client.project.open.mutate({ path: cwd });
    expect(project.path).toBe(cwd);
    expect((await sidecar.client.project.list.query()).map((p) => p.path)).toContain(cwd);
    await sidecar.client.settings.set.mutate({ key: "lastRuntime", value: { id: "scripted" } });
    expect(await sidecar.client.settings.get.query({ key: "lastRuntime" })).toEqual({ value: { id: "scripted" } });
    expect(await sidecar.client.settings.get.query({ key: "unset" })).toEqual({ value: null });
  });

  test("zod rejects a relative image path before anything runs", async () => {
    const error = await sidecar.client.session.prompt.mutate({ sessionId: "x", text: "hi", images: ["pixel.png"] }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCClientError);
    expect((error as TRPCClientError<AppRouter>).data?.code).toBe("BAD_REQUEST");
  });

  let sessionId: string;

  test("session.create, a live subscription, prompt with an image, steer, queue, withdraw, abort, then stop", async () => {
    const opened = await sidecar.client.session.create.mutate({ runtime: "scripted", cwd });
    sessionId = opened.session.id;
    expect(opened.session.opens).toBe(1);
    expect(opened.controls).toEqual({ steer: true, withdraw: true });
    expect(opened.capabilities.images).toBe(true);

    const items: SessionStreamItem[] = [];
    const subscription = sidecar.client.session.events.subscribe(
      { sessionId },
      { onData: (item) => items.push(item as SessionStreamItem), onError: (error) => items.push({ kind: "synced", live: false, error } as never) },
    );
    await until(() => items.some((i) => i.kind === "synced"));
    const subscriptionId = await until(() => {
      const line = sidecar.sent.find((l) => l.includes('"session.events"'));
      return line ? (JSON.parse(line) as { id: number }).id : undefined;
    });

    const prompt = await sidecar.client.session.prompt.mutate({ sessionId, text: "hello [slow]", images: [join(cwd, "pixel.png")] });
    expect(prompt.kind).toBe("accepted");
    // The image was copied by content and oar got that path.
    const stored = readdirSync(join(dataDir, "attachments"));
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatch(/^[0-9a-f]{64}\.png$/);
    expect(JSON.stringify(prompt.request.body)).toContain(join(dataDir, "attachments", stored[0]!));
    expect(JSON.stringify(prompt.request.body)).not.toContain("iVBOR");

    await until(() => items.some((i) => eventKinds(i).includes("tool_call_ended")));
    const steer = await sidecar.client.session.steer.mutate({ sessionId, text: "nudge" });
    expect(["accepted", "rejected"]).toContain(steer.kind);
    const inputId = crypto.randomUUID();
    expect((await sidecar.client.session.queue.mutate({ sessionId, text: "later", inputId })).kind).toBe("accepted");
    expect((await sidecar.client.session.withdraw.mutate({ sessionId, inputId })).kind).toBe("accepted");
    expect((await sidecar.client.session.abort.mutate({ sessionId })).kind).toBe("accepted");

    await until(() => items.some((i) => eventKinds(i).includes("turn_ended")));
    const diff = await until(() => items.find((i) => i.kind === "git_diff"));
    expect(diff.kind === "git_diff" && diff.diff).toContain("+two");
    const streamIds = new Set(items.flatMap((i) => (i.kind === "record" ? [i.streamId] : [])));
    expect([...streamIds]).toEqual(["0"]);

    // Unsubscribing sends subscription.stop; the server ends the call with done.
    subscription.unsubscribe();
    expect(sidecar.sent).toContain(JSON.stringify({ id: subscriptionId, type: "subscription.stop" }));
    await until(() => sidecar.received.includes(JSON.stringify({ id: subscriptionId, done: true })));
    const count = sidecar.received.filter((l) => l.startsWith(`{"id":${subscriptionId},`)).length;
    await sidecar.client.session.prompt.mutate({ sessionId, text: "after stop" });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sidecar.received.filter((l) => l.startsWith(`{"id":${subscriptionId},`)).length).toBe(count);
  });

  test("session.list has it, titled by its first input", async () => {
    const sessions = await sidecar.client.session.list.query();
    const row = sessions.find((s) => s.id === sessionId);
    expect(row?.runtime).toBe("scripted");
    expect(row?.title).toBe("hello [slow]");
    expect(existsSync(join(dataDir, "app.db"))).toBe(true);
    expect(existsSync(join(dataDir, "sessions", sessionId, "0.jsonl"))).toBe(true);
  });

  test("session.search, session.deliver and session.setModel over the wire", async () => {
    const hits = await sidecar.client.session.search.query({ query: "HELLO [slow" });
    expect(hits.find((h) => h.session.id === sessionId)?.match).toBe("title");
    const content = await sidecar.client.session.search.query({ query: "after stop" });
    expect(content.find((h) => h.session.id === sessionId)).toMatchObject({ match: "content", snippet: "after stop" });

    // A session of its own: the resume test below counts the opens of `sessionId`.
    const other = await sidecar.client.session.create.mutate({ runtime: "scripted", cwd });
    const items: SessionStreamItem[] = [];
    const subscription = sidecar.client.session.events.subscribe(
      { sessionId: other.session.id },
      { onData: (item) => items.push(item as SessionStreamItem) },
    );
    const delivered = await sidecar.client.session.deliver.mutate({ sessionId: other.session.id, text: "delivered", when: "now" });
    expect(delivered.landed).toBe("prompted");
    await until(() => items.some((i) => eventKinds(i).includes("turn_ended")));

    const reopened = await sidecar.client.session.setModel.mutate({ sessionId: other.session.id, model: "script-1" });
    expect(reopened.session.model).toBe("script-1");
    expect(reopened.session.opens).toBe(2);
    const bad = await sidecar.client.session.setModel.mutate({ sessionId: other.session.id, model: "" }).catch((e: unknown) => e);
    expect((bad as TRPCClientError<AppRouter>).data?.code).toBe("BAD_REQUEST");
    subscription.unsubscribe();
  });

  test("errors cross the wire as tRPC error shapes", async () => {
    const error = await sidecar.client.session.abort.mutate({ sessionId: "no-such-session" }).catch((e: unknown) => e);
    expect((error as TRPCClientError<AppRouter>).data?.code).toBe("NOT_FOUND");
  });

  test("a new process resumes the session (open 1) and replays open 0 from disk first", async () => {
    (sidecar.proc.stdin as import("bun").FileSink).end();
    expect(await sidecar.proc.exited).toBe(0);
    sidecar = startSidecar(dataDir);

    const items: SessionStreamItem[] = [];
    const subscription = sidecar.client.session.events.subscribe({ sessionId }, { onData: (item) => items.push(item as SessionStreamItem) });
    await until(() => items.some((i) => i.kind === "synced"));
    const synced = items.find((i) => i.kind === "synced");
    expect(synced).toEqual({ kind: "synced", live: false });

    const resumed = await sidecar.client.session.resume.mutate({ sessionId });
    expect(resumed.session.opens).toBe(2);
    await sidecar.client.session.prompt.mutate({ sessionId, text: "again" });
    await until(() => items.filter((i) => eventKinds(i).includes("turn_ended")).length >= 3);
    const order = items.flatMap((i) => (i.kind === "record" ? [i.streamId] : []));
    expect([...new Set(order)]).toEqual(["0", "1"]);
    expect(order.lastIndexOf("0")).toBeLessThan(order.indexOf("1"));
    subscription.unsubscribe();
  });

  test("closing stdin ends the sidecar", async () => {
    (sidecar.proc.stdin as import("bun").FileSink).end();
    expect(await sidecar.proc.exited).toBe(0);
    expect(await sidecar.stderr()).toContain("stdin closed");
  });
});
