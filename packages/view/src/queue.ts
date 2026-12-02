import type { ConversationInput, InputImage, SessionView } from "@botiverse/oar/browser";

/** An input that is waiting, was taken back, or was never sent. */
export interface QueueEntry {
  /** `ConversationInput.id`. */
  readonly key: string;
  readonly inputId?: string;
  readonly text: string;
  readonly images: readonly InputImage[];
  /** `ConversationInput.state`: `pending`, `accepted`, `withdrawn`, `dropped`, … */
  readonly state: ConversationInput["state"];
  readonly reason?: ConversationInput["reason"];
  /** oar holds it in this process (`statusState.adapterQueue`): withdraw can take it back. */
  readonly held: boolean;
  /**
   * It never reached the runtime: dropped (`turn_interrupted`, `runtime_exited`,
   * `runtime_refused`), or still waiting in a stream that is not the live one
   * (the process that held it is gone). The user decides whether to send it again.
   */
  readonly unsent: boolean;
}

/**
 * The queue a UI lists, from the two folds oar gives (issue #342): the
 * adapter's queue (`reduceAdapterQueue`, kept in `SessionView.statusState.adapterQueue`)
 * and each input's `ConversationInput.state`. Nothing else is stored.
 *
 * `liveStreamId` is the stream of the open this process holds (`null` when
 * the session is not open): an input still waiting in an earlier stream was
 * held by a process that is gone, so it was not sent.
 */
export function queueEntries(view: SessionView, liveStreamId: string | null): QueueEntry[] {
  const held = new Set((view.statusState?.adapterQueue?.inputs ?? []).map((input) => input.inputId));
  const entries: QueueEntry[] = [];
  const seen = new Set<string>();
  const add = (input: ConversationInput) => {
    if (seen.has(input.id)) return;
    seen.add(input.id);
    const lastAttempt = input.attempts[input.attempts.length - 1];
    const waiting = input.state === "pending" || input.state === "accepted";
    const orphaned = waiting && lastAttempt !== undefined && lastAttempt.streamId !== liveStreamId;
    entries.push({
      key: input.id,
      ...(input.inputId ? { inputId: input.inputId } : {}),
      text: input.input,
      images: input.images ?? [],
      state: input.state,
      ...(input.reason ? { reason: input.reason } : {}),
      held: input.inputId !== undefined && held.has(input.inputId) && !orphaned,
      unsent: input.state === "dropped" || orphaned,
    });
  };
  for (const input of view.pendingInputs) add(input);
  // Dropped inputs leave `pendingInputs` for `messages`; they stay in the list as unsent.
  for (const input of view.conversation.inputs.values()) {
    if (input.state === "dropped" && input.turn === undefined) add(input);
  }
  return entries;
}
