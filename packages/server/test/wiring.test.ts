/**
 * The procedures the app's remaining controls are wired to (task #594):
 * `session.deliver` (queue tray "立即发送"), `session.setModel` (the model
 * popover inside a session) and `session.search` (⌘K). On oar's scripted
 * runtime, in process; `contract.test.ts` covers the wire.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { snippetAround } from "../src/app-services.ts";
import { collect, scriptedServices, tempDir, turnsEnded } from "./helpers.ts";

const dataDir = tempDir("wiring-data");
const projectDir = join(tempDir("wiring-cwd"), "demo-repo");
mkdirSync(projectDir, { recursive: true });
const services = scriptedServices(dataDir);
afterAll(() => services.dispose());

describe("session.deliver", () => {
  test("idle: a new turn (prompted); running: steered into it", async () => {
    const { session } = await services.sessions.create({ runtime: "scripted", cwd: projectDir });
    const events = collect(services, session.id);
    const first = await services.sessions.deliver(session.id, "first [slow]", {});
    expect(first.landed).toBe("prompted");
    await events.until((items) =>
      items.some((i) => i.kind === "record" && i.record.kind === "frame" && i.record.body.events.some((e) => e.kind === "tool_call_ended")),
    );
    const inputId = crypto.randomUUID();
    const second = await services.sessions.deliver(session.id, "now please", { inputId });
    expect(second).toEqual({ landed: "steered", inputId });
    await services.sessions.abort(session.id);
    await events.until((items) => turnsEnded(items) >= 1);
    await events.stop();
  });

  test("a withdrawn queued input sent now: withdraw, then deliver (the queue tray's 立即发送)", async () => {
    const { session } = await services.sessions.create({ runtime: "scripted", cwd: projectDir });
    const events = collect(services, session.id);
    await services.sessions.prompt(session.id, "busy [slow]", {});
    const queuedId = crypto.randomUUID();
    expect((await services.sessions.queue(session.id, "queued one", { inputId: queuedId })).kind).toBe("accepted");
    expect((await services.sessions.withdraw(session.id, queuedId)).kind).toBe("accepted");
    const sent = await services.sessions.deliver(session.id, "queued one", { inputId: crypto.randomUUID() });
    expect(sent.landed).toBe("steered");
    await services.sessions.abort(session.id);
    await events.until((items) => turnsEnded(items) >= 1);
    await events.stop();
  });
});

describe("session.setModel", () => {
  test("reopens the session on the model (a new open, resumed), and refuses while a turn runs", async () => {
    const { session } = await services.sessions.create({ runtime: "scripted", cwd: projectDir });
    const events = collect(services, session.id);
    await services.sessions.prompt(session.id, "hold on [slow]", {});
    await events.until((items) =>
      items.some((i) => i.kind === "record" && i.record.kind === "frame" && i.record.body.events.some((e) => e.kind === "tool_call_ended")),
    );
    const busy = await services.sessions.setModel(session.id, "script-1").catch((e: unknown) => e);
    expect((busy as { code?: string }).code).toBe("PRECONDITION_FAILED");
    await services.sessions.abort(session.id);
    await events.until((items) => turnsEnded(items) >= 1);

    const reopened = await services.sessions.setModel(session.id, "script-1");
    expect(reopened.session.model).toBe("script-1");
    expect(reopened.session.opens).toBe(2);
    expect(services.sessions.list().find((s) => s.id === session.id)?.model).toBe("script-1");

    // The same subscription keeps going: the next turn is in stream "1".
    await services.sessions.prompt(session.id, "after switch", {});
    await events.until((items) => turnsEnded(items) >= 2);
    const streams = new Set(events.items.flatMap((i) => (i.kind === "record" ? [i.streamId] : [])));
    expect([...streams]).toEqual(["0", "1"]);

    const back = await services.sessions.setModel(session.id, null);
    expect(back.session.model).toBeNull();
    expect(back.session.opens).toBe(3);
    await events.stop();
  });
});

describe("session.search", () => {
  test("matches titles, projects, runtimes and the inputs sent (with a snippet)", async () => {
    const { session } = await services.sessions.create({ runtime: "scripted", cwd: projectDir });
    const events = collect(services, session.id);
    await services.sessions.prompt(session.id, "Fix the failing subtract test in math.js please", {});
    await events.until((items) => turnsEnded(items) >= 1);
    await events.stop();

    const byTitle = services.sessions.search("FAILING subtract");
    expect(byTitle.find((h) => h.session.id === session.id)?.match).toBe("title");

    const byProject = services.sessions.search("demo-repo");
    expect(byProject.map((h) => h.match)).toContain("project");

    // A second turn's input is not in the title: found in the journal.
    const again = collect(services, session.id);
    await services.sessions.prompt(session.id, "now also cover negative numbers in multiply()", {});
    await again.until((items) => turnsEnded(items) >= 2);
    await again.stop();
    const byContent = services.sessions.search("negative numbers");
    const hit = byContent.find((h) => h.session.id === session.id);
    expect(hit?.match).toBe("content");
    expect(hit?.snippet).toContain("negative numbers");

    expect(services.sessions.search("no such words anywhere")).toEqual([]);
    expect(services.sessions.search("", 2)).toHaveLength(2);
  });

  test("snippetAround keeps the match and marks cut ends", () => {
    const text = `${"a ".repeat(60)}needle${" b".repeat(60)}`;
    const snippet = snippetAround(text, text.indexOf("needle"), 6, 10);
    expect(snippet).toContain("needle");
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
  });
});
