/**
 * Queued messages tray docked flush above the composer:
 * header `排队 · 本回合结束后发送` + rows with `编辑`, `立即发送`, and `撤回`.
 */
import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "nsh/base";
import { editQueueEntry, queue, queueEntryActions, sendQueueEntryNow, withdrawQueueEntry } from "../store";

export function QueueTray() {
  return (
    <If when={queue().length > 0}>
      <View
        testID="queue"
        class="mx-3.5 rounded-t-[10px] bg-inset border border-b-0 border-line p-1.5 gap-[2px]"
      >
        <View class="flex-row items-center gap-1.5 px-1.5 pt-0.5 pb-1">
          <Text class="text-[11px] font-semibold tracking-[0.04em] text-ink-3">排队 · 本回合结束后发送</Text>
        </View>
        <Each of={queue()} key={(entry) => entry.key}>
          {(entry, idx) => (
            <View
              testID={`queue-item:${idx()}`}
              class="min-h-[32px] pl-2 pr-1.5 rounded-[8px] flex-row items-center gap-2 hover:bg-surface"
            >
              <If when={entry().unsent}>
                <View class="h-[18px] px-1.5 rounded-[5px] bg-orange-tint items-center justify-center">
                  <Text class="text-[10.5px] font-semibold text-orange">未发送</Text>
                </View>
              </If>
              <If when={!entry().unsent}>
                <View class="h-[18px] min-w-[18px] px-1.5 rounded-[5px] bg-hover-2 items-center justify-center">
                  <Text class="text-[10.5px] font-semibold text-ink-2">{`${idx() + 1}`}</Text>
                </View>
              </If>
              <Text class="flex-1 text-[12.5px] text-ink line-clamp-1">{entry().text}</Text>
              <View
                class="flex-row items-center gap-[2px]"
                tooltip={
                  queueEntryActions(entry()).reason ? (
                    <Tooltip class="rounded-[6px] bg-tooltip-bg px-2 py-1 shadow-overlay">
                      <Text class="text-[11.5px] text-tooltip-fg">{queueEntryActions(entry()).reason ?? ""}</Text>
                    </Tooltip>
                  ) : undefined
                }
              >
                <Button
                  testID={`queue-edit:${idx()}`}
                  disabled={!queueEntryActions(entry()).withdrawable}
                  class="h-[24px] px-2 rounded-[6px] items-center justify-center hover:bg-hover-2 disabled:opacity-40"
                  onPress={() => void editQueueEntry(entry())}
                >
                  <Text class="text-[11.5px] font-medium text-ink-2">编辑</Text>
                </Button>
                <Button
                  testID={`queue-send-now:${idx()}`}
                  disabled={!queueEntryActions(entry()).withdrawable}
                  class="h-[24px] px-2 rounded-[6px] items-center justify-center hover:bg-hover-2 disabled:opacity-40"
                  onPress={() => void sendQueueEntryNow(entry())}
                >
                  <Text class="text-[11.5px] font-medium text-ink-2">立即发送</Text>
                </Button>
                <Button
                  testID={`queue-withdraw:${idx()}`}
                  disabled={!queueEntryActions(entry()).withdrawable}
                  class="h-[24px] px-2 rounded-[6px] items-center justify-center hover:bg-hover-2 disabled:opacity-40"
                  onPress={() => void withdrawQueueEntry(entry())}
                >
                  <Text class="text-[11.5px] font-medium text-ink-2">撤回</Text>
                </Button>
              </View>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}
