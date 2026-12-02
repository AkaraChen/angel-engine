import { initialSessionView, reduceSessionView } from "@botiverse/oar/observe";
import type { RawEvent, SessionView } from "@botiverse/oar/browser";

/** One stored or live stream: the records of one open (`<openN>.jsonl`), `streamId` `"<openN>"`. */
export interface RecordStream {
  readonly streamId: string;
  readonly records: readonly RawEvent[];
}

/**
 * The session view of a session's streams: each stream fed to
 * `reduceSessionView` in turn, in `(openN, seq)` order. The order of the
 * streams is the caller's: sort them with `byOpen` first.
 */
export function foldStreams(streams: readonly RecordStream[], view: SessionView = initialSessionView()): SessionView {
  let next = view;
  for (const stream of streams) {
    for (const record of stream.records) next = reduceSessionView(next, record, stream.streamId);
  }
  return next;
}

/** Orders streams by their open number (`"10"` after `"9"`). */
export function byOpen(a: RecordStream, b: RecordStream): number {
  return Number(a.streamId) - Number(b.streamId);
}

/** The streamId of open `openN`. */
export const streamIdOf = (openN: number) => String(openN);
