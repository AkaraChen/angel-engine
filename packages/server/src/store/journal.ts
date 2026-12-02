import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { RawEvent, SessionView } from "@botiverse/oar/browser";
import { foldStreams, streamIdOf, type RecordStream } from "@angel-engine/view";

/**
 * `sessions/<sessionId>/<openN>.jsonl`: oar RawEvents verbatim, one per line,
 * append-only. Each open of a session (create or resume) writes a file of its
 * own; `seq` only rises within one stream, so the global order is
 * `(openN, seq)` and each file is one `streamId` (`"<openN>"`).
 */

/** Parses a journal's text: one RawEvent per complete line. An unterminated last line (a crash mid-write) is dropped. */
export function parseJournal(text: string): RawEvent[] {
  const end = text.lastIndexOf("\n");
  if (end < 0) return [];
  const records: RawEvent[] = [];
  for (const line of text.slice(0, end).split("\n")) {
    if (line.trim().length === 0) continue;
    records.push(JSON.parse(line) as RawEvent);
  }
  // Every open writes a file of its own, so a half line a crash left can only
  // be the last one of its file: anything else that does not parse is
  // corruption, and JSON.parse throws for it.
  return records;
}

/** One RawEvent as one journal line. */
export function encodeRecord(record: RawEvent): string {
  return `${JSON.stringify(record)}\n`;
}

export class SessionJournal {
  constructor(readonly dir: string) {}

  /** The open numbers that have a file, ascending (numerically: `10` after `9`). */
  opens(): number[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .map((name) => /^(\d+)\.jsonl$/.exec(name)?.[1])
      .filter((n): n is string => n !== undefined)
      .map(Number)
      .sort((a, b) => a - b);
  }

  file(openN: number): string {
    return join(this.dir, `${openN}.jsonl`);
  }

  /** Records of one open, its unterminated last line dropped. */
  read(openN: number): RawEvent[] {
    const file = this.file(openN);
    if (!existsSync(file)) return [];
    return parseJournal(readFileSync(file, "utf8"));
  }

  /** Every stored record in `(openN, seq)` order, each with its streamId. */
  readAll(): { streamId: string; record: RawEvent }[] {
    const out: { streamId: string; record: RawEvent }[] = [];
    for (const openN of this.opens()) {
      for (const record of this.read(openN)) out.push({ streamId: streamIdOf(openN), record });
    }
    return out;
  }

  /** A writer appending to `<openN>.jsonl`. */
  writer(openN: number): JournalWriter {
    mkdirSync(this.dir, { recursive: true });
    return new JournalWriter(this.file(openN));
  }
}

export class JournalWriter {
  constructor(readonly file: string) {}

  append(record: RawEvent) {
    appendFileSync(this.file, encodeRecord(record));
  }
}

/** A journal's streams, in `(openN, seq)` order: one per `<openN>.jsonl`. */
export function journalStreams(journal: SessionJournal): RecordStream[] {
  return journal.opens().map((openN) => ({ streamId: streamIdOf(openN), records: journal.read(openN) }));
}

/** The UI view of a stored session: its streams fed to `reduceSessionView` in order (the same fold the app uses). */
export function restoreJournal(journal: SessionJournal): SessionView {
  return foldStreams(journalStreams(journal));
}
