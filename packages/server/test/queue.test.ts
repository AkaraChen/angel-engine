/**
 * The queue a UI lists is derived, never stored (issue #342): oar's
 * adapter-queue fold (`reduceAdapterQueue`, which `reduceSessionView` keeps
 * in `SessionView.statusState.adapterQueue`; oar 0.142.0 does not export the
 * reducer itself) and each input's `ConversationInput.state`.
 *
 * The records are a real Claude session through this server (sanitized by
 * scripts/sanitize-fixture.ts): a prompt that runs `sleep 6`, then
 * `queue(alpha)`, `queue(beta)`, `withdraw(beta)` during it; alpha is
 * dispatched after the first turn.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { RawEvent } from "@botiverse/oar/browser";
import { foldStreams, queueEntries } from "@angel-engine/view";
import { parseJournal } from "../src/store/journal.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const records: RawEvent[] = parseJournal(await Bun.file(join(import.meta.dir, "fixtures/claude-queue.jsonl")).text());

/** The records up to the response of the withdraw request (beta taken back, alpha still held). */
function untilWithdrawn(): RawEvent[] {
  const request = records.find((r) => r.kind === "request" && (r.body as { kind: string }).kind === "withdraw")!;
  const response = records.find((r) => r.kind === "response" && r.requestId === (request as { id: string }).id)!;
  return records.filter((r) => r.seq <= response.seq);
}

const view = (streams: { streamId: string; records: RawEvent[] }[]) => foldStreams(streams);

describe("queue merge (adapter queue × ConversationInput.state)", () => {
  test("the fixture is what the test says it is", () => {
    const kinds = records.flatMap((r) => (r.kind === "request" ? [(r.body as { kind: string }).kind] : []));
    // The dispatch of a held input is a new prompt that `carries` its inputId.
    expect(kinds).toEqual(["open", "prompt", "queue", "queue", "withdraw", "prompt"]);
    const dispatch = records.filter((r) => r.kind === "request").at(-1)!;
    expect((dispatch.body as { carries?: string[] }).carries).toEqual([A]);
    const queued = records.filter((r) => r.kind === "response" && (r.body as { queued?: string }).queued === "adapter");
    expect(queued.length).toBe(2);
  });

  test("while the turn runs: alpha is held by oar, beta was withdrawn", () => {
    const live = view([{ streamId: "0", records: untilWithdrawn() }]);
    expect(live.statusState?.adapterQueue?.inputs.map((i) => i.inputId)).toEqual([A]);
    const entries = queueEntries(live, "0");
    expect(entries.map((e) => ({ inputId: e.inputId, text: e.text, state: e.state, held: e.held, unsent: e.unsent }))).toEqual([
      { inputId: A, text: "Reply with the single word: alpha", state: "accepted", held: true, unsent: false },
    ]);
    const beta = [...live.conversation.inputs.values()].find((i) => i.inputId === B);
    expect(beta?.state).toBe("withdrawn");
  });

  test("after the turn: alpha was dispatched as the next turn and the queue is empty", () => {
    const done = view([{ streamId: "0", records }]);
    expect(queueEntries(done, "0")).toEqual([]);
    expect(done.statusState?.adapterQueue).toBeUndefined();
    const flow = done.messages.map((m) => (m.kind === "input" ? `input:${m.input.input}` : m.kind === "turn" ? `turn:${m.outcome?.kind}` : m.kind));
    expect(flow).toEqual([
      "input:Use the Bash tool to run exactly `sleep 6 && echo slept`, then reply with one word: done.",
      "turn:completed",
      "input:Reply with the single word: alpha",
      "turn:completed",
    ]);
  });

  test("the process died with alpha held (no exit record): alpha is unsent once that open is gone", () => {
    const crashed = view([{ streamId: "0", records: untilWithdrawn() }]);
    // Not open any more in this process:
    expect(queueEntries(crashed, null).map((e) => [e.inputId, e.held, e.unsent])).toEqual([[A, false, true]]);
    // Reopened (stream "1", a resume that has not sent anything yet): still unsent.
    const reopened = view([
      { streamId: "0", records: untilWithdrawn() },
      { streamId: "1", records: [] },
    ]);
    expect(queueEntries(reopened, "1").map((e) => [e.inputId, e.unsent])).toEqual([[A, true]]);
  });

  test("a withdrawn input never shows as queued, live or restored", () => {
    for (const live of ["0", null]) {
      const entries = queueEntries(view([{ streamId: "0", records: untilWithdrawn() }]), live);
      expect(entries.some((e) => e.inputId === B)).toBe(false);
    }
  });
});
