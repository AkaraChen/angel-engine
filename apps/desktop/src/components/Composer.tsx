/**
 * Bottom composer dock:
 * - Queued messages tray (`QueueTray`)
 * - Rounded elevated input box with image attachment chips / file drop & paste
 * - Live mode hint line (`追加指令会插入当前回合（steer）…` / `加入队列，本回合结束后发送…`)
 * - Action row: attach clip, agent+model popover, `Steer | 排队` segment, Stop (Esc), Send (⏎)
 * - Footer shortcut hint line
 */
import { signal, Text, View } from "nsh";
import { Button, Input, Tooltip } from "nsh/base";
import { basenameOf } from "../lib/format";
import {
  abort,
  activeComposerMode,
  addImages,
  composerImages,
  composerText,
  controls,
  isPending,
  isRunning,
  removeImage,
  setComposerMode,
  setComposerText,
  submit,
} from "../store";
import { Icon } from "./Icons";
import { ModelPopover } from "./ModelPopover";
import { QueueTray } from "./QueueTray";

export function Composer() {
  const imagePath = signal("");
  const attachOpen = signal(false);
  const dragging = signal(false);

  const handleSubmit = () => {
    if (isRunning()) {
      void submit(activeComposerMode());
    } else {
      void submit("prompt");
    }
  };

  const modeHint = () =>
    activeComposerMode() === "steer"
      ? "追加指令会插入当前回合（steer）…"
      : "加入队列，本回合结束后发送…";

  const placeholder = () => (isRunning() ? "输入消息…" : "输入消息，按 Enter 发送…");

  return (
    <View
      class="shrink-0 px-4 pb-[18px] pt-1 bg-surface"
      onFileDragEnter={() => dragging.set(true)}
      onFileDragLeave={() => dragging.set(false)}
      onFileDrop={(e) => {
        dragging.set(false);
        if (controls().images) addImages(e.uris);
      }}
    >
      <View class="w-full max-w-[720px] self-center">
        <QueueTray />
        <View
          testID="composer-box"
          class={
            dragging()
              ? "rounded-[14px] bg-field border-2 border-accent shadow-card pt-2.5 px-3 pb-2 gap-1.5"
              : "rounded-[14px] bg-field border border-line shadow-card pt-2.5 px-3 pb-2 gap-1.5"
          }
        >
          <If when={composerImages().length > 0}>
            <View class="flex-row flex-wrap gap-1.5 pb-1">
              <Each of={composerImages()}>
                {(path) => (
                  <Button
                    class="h-[28px] pl-1.5 pr-2 rounded-[8px] bg-surface border border-line-strong shadow-btn flex-row items-center gap-1.5"
                    onPress={() => removeImage(path())}
                  >
                    <View class="w-[18px] h-[18px] rounded-[4px] bg-accent-tint items-center justify-center">
                      <Icon name="file" size={11} color="accent-ink" />
                    </View>
                    <Text class="text-[11.5px] text-ink">{basenameOf(path())}</Text>
                    <Icon name="x" size={11} color="ink-3" />
                  </Button>
                )}
              </Each>
            </View>
          </If>

          <If when={controls().images && attachOpen()}>
            <View class="flex-row items-center gap-1.5 pb-1">
              <Input
                testID="image-path"
                class="flex-1 h-[28px] rounded-[8px] border border-line-strong bg-inset px-2.5 font-mono text-[11.5px] text-ink placeholder:text-ink-3"
                placeholder="输入图片绝对路径后按回车，或直接拖放图片到这里"
                value={imagePath()}
                onChange={(e) => imagePath.set(e.value)}
                onSubmit={() => {
                  const trimmed = imagePath().trim();
                  if (trimmed) {
                    addImages([trimmed]);
                    imagePath.set("");
                    attachOpen.set(false);
                  }
                }}
              />
              <Button
                class="h-[28px] px-2 rounded-[8px] bg-hover-2 items-center justify-center"
                onPress={() => {
                  const trimmed = imagePath().trim();
                  if (trimmed) addImages([trimmed]);
                  imagePath.set("");
                  attachOpen.set(false);
                }}
              >
                <Text class="text-[11.5px] font-medium text-ink">添加</Text>
              </Button>
            </View>
          </If>

          <Input
            testID="composer"
            class="min-h-[40px] text-[13.5px] leading-[1.5] text-ink placeholder:text-ink-3"
            multiline
            submitBehavior="submit"
            placeholder={placeholder()}
            value={composerText()}
            onChange={(e) => setComposerText(e.value)}
            onSubmit={handleSubmit}
            onPaste={(e) => {
              if (controls().images && e.uris.length > 0) addImages(e.uris);
            }}
          />

          <If when={isRunning()}>
            <Text class="text-[11.5px] text-ink-3 px-0.5" testID="mode-hint">
              {modeHint()}
            </Text>
          </If>

          <View class="flex-row items-center gap-1.5 pt-0.5">
            <If when={controls().images}>
              <Button
                testID="attach-btn"
                class="w-7 h-7 rounded-[8px] items-center justify-center hover:bg-hover-2"
                onPress={() => attachOpen.set(!attachOpen())}
                tooltip={
                  <Tooltip class="rounded-[6px] bg-tooltip-bg px-2 py-1 shadow-overlay">
                    <Text class="text-[11.5px] text-tooltip-fg">添加图片</Text>
                  </Tooltip>
                }
              >
                <Icon name="clip" size={15} color="ink-2" />
              </Button>
            </If>

            <ModelPopover
              anchorId="composer"
              triggerTestID="composer-model-btn"
              variant="ghost"
              placement="top"
              align="start"
            />

            <View class="flex-1" />

            <If when={isRunning()}>
              <View class="flex-row p-[2px] bg-hover-2 rounded-[8px] gap-[2px]" testID="mode-seg">
                <Button
                  testID="mode-steer"
                  disabled={!controls().steer}
                  class={
                    activeComposerMode() === "steer"
                      ? "px-2.5 py-[3px] rounded-[6px] bg-surface shadow-btn disabled:opacity-45"
                      : "px-2.5 py-[3px] rounded-[6px] disabled:opacity-45"
                  }
                  onPress={() => setComposerMode("steer")}
                >
                  <Text class={activeComposerMode() === "steer" ? "text-[12px] font-medium text-ink" : "text-[12px] font-medium text-ink-2"}>
                    Steer
                  </Text>
                </Button>
                <Button
                  testID="mode-queue"
                  class={
                    activeComposerMode() === "queue"
                      ? "px-2.5 py-[3px] rounded-[6px] bg-surface shadow-btn"
                      : "px-2.5 py-[3px] rounded-[6px]"
                  }
                  onPress={() => setComposerMode("queue")}
                >
                  <Text class={activeComposerMode() === "queue" ? "text-[12px] font-medium text-ink" : "text-[12px] font-medium text-ink-2"}>
                    排队
                  </Text>
                </Button>
              </View>

              <Button
                testID="abort"
                class="w-[30px] h-[30px] rounded-[9px] bg-surface border border-line-strong shadow-btn items-center justify-center hover:bg-hover"
                onPress={() => void abort()}
                tooltip={
                  <Tooltip class="rounded-[6px] bg-tooltip-bg px-2 py-1 shadow-overlay">
                    <Text class="text-[11.5px] text-tooltip-fg">中止本回合 (Esc)</Text>
                  </Tooltip>
                }
              >
                <View class="w-[9px] h-[9px] rounded-[2px] bg-ink" />
              </Button>
            </If>

            <Button
              testID="send"
              disabled={isPending()}
              class="w-[30px] h-[30px] rounded-[9px] bg-ink items-center justify-center disabled:opacity-40"
              onPress={handleSubmit}
              tooltip={
                <Tooltip class="rounded-[6px] bg-tooltip-bg px-2 py-1 shadow-overlay">
                  <Text class="text-[11.5px] text-tooltip-fg">发送 (⏎)</Text>
                </Tooltip>
              }
            >
              <Icon name="up" size={15} color="surface" />
            </Button>
          </View>
        </View>

        <Text class="pt-2 text-center text-[11px] text-ink-3" testID="composer-hint">
          ⏎ 发送 · ⇧⏎ 换行 · ⌥⏎ 切换 Steer / 排队 · Esc 中止
        </Text>
      </View>
    </View>
  );
}
