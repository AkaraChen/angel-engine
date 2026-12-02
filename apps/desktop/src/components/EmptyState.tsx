/**
 * Empty / New Chat screen matching the reference gist:
 * centered serif greeting by the local hour (`早上好` / `下午好` / `晚上好`; no made-up name), floating composer card with
 * placeholder `今天想做点什么？`, attachment toggle, project selector,
 * agent+model selector, and terracotta send button.
 */
import { signal, Text, token, View } from "nsh";
import { Button, Input, Tooltip } from "nsh/base";
import { basenameOf } from "../lib/format";
import {
  addImages,
  composerImages,
  composerText,
  controls,
  isPending,
  removeImage,
  setComposerText,
  submit,
} from "../store";
import { Icon } from "./Icons";
import { ModelPopover } from "./ModelPopover";
import { ProjectPopover } from "./ProjectPopover";

/** The greeting of the local hour. The app knows no user name, so it shows none. */
export function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return "早上好";
  if (hour >= 12 && hour < 18) return "下午好";
  return "晚上好";
}

export function EmptyState() {
  const attachOpen = signal(false);
  const imagePath = signal("");
  const dragging = signal(false);

  const handleSend = () => void submit("prompt");

  return (
    <View
      class="flex-1 items-center justify-center px-4 pb-[96px] bg-surface"
      onFileDragEnter={() => dragging.set(true)}
      onFileDragLeave={() => dragging.set(false)}
      onFileDrop={(e) => {
        dragging.set(false);
        if (controls().images) addImages(e.uris);
      }}
    >
      <View class="w-full max-w-[680px] items-center gap-[26px]">
        <Text
          testID="empty-greeting"
          class="text-[32px] leading-[1.2] text-ink text-center"
          style={{ fontFamily: token("font-serif") as string }}
        >
          {greetingFor(new Date().getHours())}
        </Text>

        <View
          class={
            dragging()
              ? "w-full rounded-[14px] bg-field border-2 border-accent shadow-card p-3 gap-2"
              : "w-full rounded-[14px] bg-field border border-line shadow-card p-3 gap-2"
          }
        >
          <If when={composerImages().length > 0}>
            <View class="flex-row flex-wrap gap-1.5">
              <Each of={composerImages()}>
                {(path) => (
                  <Button
                    class="h-[28px] pl-1.5 pr-2 rounded-[8px] bg-surface border border-line-strong shadow-btn flex-row items-center gap-1.5"
                    onPress={() => removeImage(path())}
                  >
                    <Icon name="file" size={12} color="accent-ink" />
                    <Text class="text-[11.5px] text-ink">{basenameOf(path())}</Text>
                    <Icon name="x" size={11} color="ink-3" />
                  </Button>
                )}
              </Each>
            </View>
          </If>

          <If when={controls().images && attachOpen()}>
            <View class="flex-row items-center gap-1.5">
              <Input
                testID="image-path"
                class="flex-1 h-[28px] rounded-[8px] border border-line-strong bg-inset px-2.5 font-mono text-[11.5px] text-ink placeholder:text-ink-3"
                placeholder="输入图片绝对路径后按回车，或直接拖放图片"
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
            </View>
          </If>

          <Input
            testID="composer"
            class="min-h-[56px] text-[13.5px] leading-[1.5] text-ink placeholder:text-ink-3"
            multiline
            submitBehavior="submit"
            placeholder="今天想做点什么？"
            value={composerText()}
            onChange={(e) => setComposerText(e.value)}
            onSubmit={handleSend}
            onPaste={(e) => {
              if (controls().images && e.uris.length > 0) addImages(e.uris);
            }}
          />

          <View class="flex-row items-center gap-1.5 flex-wrap">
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
                <Icon name="plus" size={15} color="ink-2" />
              </Button>
            </If>

            <ProjectPopover variant="ghost" triggerTestID="project-picker-btn" />

            <View class="flex-1" />

            <ModelPopover
              anchorId="empty"
              triggerTestID="model-btn"
              variant="ghost"
              placement="bottom"
              align="end"
            />

            <Button
              testID="send"
              disabled={isPending()}
              class="w-[30px] h-[30px] rounded-[9px] bg-claude-brand items-center justify-center disabled:opacity-40"
              onPress={handleSend}
              tooltip={
                <Tooltip class="rounded-[6px] bg-tooltip-bg px-2 py-1 shadow-overlay">
                  <Text class="text-[11.5px] text-tooltip-fg">开始对话 (⏎)</Text>
                </Tooltip>
              }
            >
              <Icon name="up" size={15} rawColor="#ffffff" />
            </Button>
          </View>
        </View>
      </View>
    </View>
  );
}
