/**
 * Restoring a session from disk: two opens of one session (two processes)
 * write `0.jsonl` and `1.jsonl`; folding them as streams `"0"`, `"1"` in that
 * order must give exactly the view the live client built while it watched.
 *
 * Reverse controls: `RESTORE_MUTANT=reverse-order` or `RESTORE_MUTANT=keep-partial`
 * swaps in a broken restore (streams in the wrong order / the unterminated
 * last line kept), and these same assertions fail. The suite also checks that
 * both mutants are caught, so it cannot pass vacuously.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { RawEvent, SessionView } from "@botiverse/oar/browser";
import { foldStreams, type RecordStream } from "@angel-engine/view";
import type { AppServices } from "../src/app-services.ts";
import { journalStreams, parseJournal, restoreJournal, SessionJournal } from "../src/store/journal.ts";
import { collect, records, scriptedServices, tempDir, turnsEnded } from "./helpers.ts";

type Restore = (journal: SessionJournal) => SessionView;

/** Broken restores, for the reverse controls. */
const mutants: Record<string, Restore> = {
  // Streams fed newest first.
  "reverse-order": (journal) => foldStreams(journalStreams(journal).reverse()),
  // Every line parsed, the unterminated last one included.
  "keep-partial": (journal) =>
    foldStreams(
      journal.opens().map((openN) => ({
        streamId: String(openN),
        records: readFileSync(journal.file(openN), "utf8")
          .split("\n")
          .filter((line) => line.length > 0)
          .map((line) => JSON.parse(line) as RawEvent),
      })),
    ),
};

const mutant = process.env.RESTORE_MUTANT;
if (mutant && !mutants[mutant]) throw new Error(`unknown RESTORE_MUTANT ${mutant}`);
const restore: Restore = mutant ? mutants[mutant]! : restoreJournal;

let dataDir: string;
let sessionId: string;
/** The records each open's live subscriber received in memory, as received: the trajectory a restore must reproduce. */
let trajectory: RecordStream[];
/** The view the app built after the restart (stream 0 replayed, stream 1 live). */
let appView: SessionView;
let journal: SessionJournal;

const streamRecords = (items: ReturnType<typeof records>, streamId: string) => {
  const seen = new Set<number>();
  return items
    .filter((i) => i.streamId === streamId)
    .map((i) => i.record)
    .filter((r) => !seen.has(r.seq) && seen.add(r.seq) !== undefined);
};

async function turn(services: AppServices, watch: ReturnType<typeof collect>, prompt: string, abort = false) {
  const before = turnsEnded(watch.items);
  await services.sessions.prompt(sessionId, prompt, {});
  if (abort) {
    await watch.until((items) => records(items).filter((i) => i.record.kind === "frame" && i.record.body.type === "scripted/tool_end").length > before);
    await services.sessions.abort(sessionId);
  }
  await watch.until((items) => turnsEnded(items) > before);
}

beforeAll(async () => {
  dataDir = tempDir("restore");
  const cwd = tempDir("restore-cwd");

  // Process 1: create (open 0), one turn, exit.
  const first = scriptedServices(dataDir);
  sessionId = (await first.sessions.create({ runtime: "scripted", cwd })).session.id;
  const watch1 = collect(first, sessionId);
  await turn(first, watch1, "first question");
  await watch1.stop();
  await first.dispose();

  // Process 2: the app subscribes (open 0 replayed from disk), resumes (open 1),
  // one turn aborted, one completed.
  const second = scriptedServices(dataDir);
  const watch2 = collect(second, sessionId);
  await watch2.until((items) => items.some((i) => i.kind === "synced"));
  await second.sessions.resume({ sessionId });
  await turn(second, watch2, "second [slow]", true);
  await turn(second, watch2, "third question");
  await watch2.stop();
  await second.dispose();

  journal = new SessionJournal(join(dataDir, "sessions", sessionId));
  trajectory = [
    { streamId: "0", records: streamRecords(records(watch1.items), "0") },
    { streamId: "1", records: streamRecords(records(watch2.items), "1") },
  ];
  appView = foldStreams([
    { streamId: "0", records: streamRecords(records(watch2.items), "0") },
    { streamId: "1", records: streamRecords(records(watch2.items), "1") },
  ]);
});


describe(`restore${mutant ? ` (mutant: ${mutant})` : ""}`, () => {
  test("two opens wrote two journals", () => {
    expect(journal.opens()).toEqual([0, 1]);
    expect(journal.read(0).length).toBeGreaterThan(5);
    expect(journal.read(1).length).toBeGreaterThan(5);
  });

  test("each journal holds its open's records as they were delivered live", () => {
    expect(journal.read(0)).toEqual([...trajectory[0]!.records]);
    expect(journal.read(1)).toEqual([...trajectory[1]!.records]);
  });

  test("folding the journals in (openN, seq) order reproduces the live trajectory", () => {
    const expected = foldStreams(trajectory);
    const restored = restore(journal);
    expect(restored.messages).toEqual(expected.messages);
    expect(restored).toEqual(expected);
    expect(restored).toEqual(appView);
    const kinds = restored.messages.map((m) => (m.kind === "turn" ? `turn:${m.outcome?.kind}` : m.kind));
    expect(kinds).toEqual(["input", "turn:completed", "input", "turn:aborted", "input", "turn:completed"]);
    const inputs = restored.messages.flatMap((m) => (m.kind === "input" ? [m.input.input] : []));
    expect(inputs).toEqual(["first question", "second [slow]", "third question"]);
  });

  test("an unterminated last line (a crash mid-write) is dropped", () => {
    const before = restore(journal);
    const lastLine = readFileSync(journal.file(1), "utf8").trimEnd().split("\n").at(-1)!;
    appendFileSync(journal.file(1), lastLine.slice(0, Math.floor(lastLine.length / 2)));
    expect(parseJournal(readFileSync(journal.file(1), "utf8")).length).toBe(journal.read(1).length);
    expect(restore(journal)).toEqual(before);
  });
});

if (!mutant) {
  describe("reverse controls: the assertions above catch both mutants", () => {
    test("reverse-order gives another view", () => {
      expect(mutants["reverse-order"]!(journal).messages).not.toEqual(restoreJournal(journal).messages);
    });
    test("keep-partial fails on the half line", () => {
      // The half line from the test above is still at the end of 1.jsonl.
      expect(() => mutants["keep-partial"]!(journal)).toThrow();
    });
  });
}
