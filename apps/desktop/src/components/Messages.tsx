/**
 * Message stream rendering:
 * - User bubbles (right-aligned, soft grey background, asymmetric radius, image thumbnails)
 * - Assistant turns with collapsible `思考过程` blocks, inline-formatted prose,
 *   grouped consecutive `read_file` pills, command & edit cards, live thinking indicator,
 *   and turn footer stats (`N 个工具调用 · 上下文 27k / 1M`).
 */
import { Image, signal, Text, View } from "nsh";
import { Button, Collapsible } from "nsh/base";
import type { ViewMessage, ViewPart, ViewTurn } from "@botiverse/oar/browser";
import { noticeText } from "@botiverse/oar/observe";
import { toolCard, type ToolCard as ToolCardModel, type ToolPart } from "@angel-engine/view";
import { basenameOf, formatTokens } from "../lib/format";
import { countTurnTools, groupSectionParts, parseInlineMarkdown, type StreamSegment } from "../lib/stream-groups";
import { isRunning, queuedInputIds, sessionView, thinkingSeconds, turnDiff, viewRuntime } from "../store";
import { Icon, LoaderDots } from "./Icons";
import { ReadGroupChip, ToolCard } from "./ToolCard";

function Reasoning(props: { text: string }) {
  const open = signal(false);
  return (
    <Collapsible
      open={open()}
      content={
        <View testID="think-body" class="border-l-2 border-line-strong pl-2.5 py-0.5 mt-1">
          <Text class="text-[12.5px] leading-[1.55] text-ink-2">{props.text}</Text>
        </View>
      }
    >
      <Button testID="think-toggle" class="self-start flex-row items-center gap-1.5 py-0.5" onPress={() => open.set(!open())}>
        <Icon name="spark" size={14} color="ink-2" />
        <Text class="text-[12.5px] font-medium text-ink-2">思考过程</Text>
        <Icon name="chev" size={14} color="ink-2" rotateDeg={open() ? 0 : -90} />
      </Button>
    </Collapsible>
  );
}

function RichAssistantText(props: { text: string }) {
  const paragraphs = () => props.text.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  return (
    <View class="gap-2.5">
      <Each of={paragraphs()} key="index">
        {(para) => (
          <Text class="text-[13.5px] leading-[1.65] text-ink" testID="assistant-text">
            {parseInlineMarkdown(para()).map((span) =>
              span.kind === "code" ? (
                <Text class="font-mono text-[12px] bg-hover text-ink">{span.text}</Text>
              ) : span.kind === "bold" ? (
                <Text class="font-semibold text-ink">{span.text}</Text>
              ) : (
                span.text
              ),
            )}
          </Text>
        )}
      </Each>
    </View>
  );
}

function Part(props: { part: ViewPart; turnId: string }) {
  const part = () => props.part;
  return (
    <View>
      <If when={part().kind === "text"}>
        <RichAssistantText text={(part() as { text: string }).text} />
      </If>
      <If
        when={
          part().kind === "reasoning" &&
          (part() as Extract<ViewPart, { kind: "reasoning" }>).content.kind !== "empty" &&
          !(
            (part() as Extract<ViewPart, { kind: "reasoning" }>).content.kind === "text" &&
            (part() as { content: { text: string } }).content.text.trim() === ""
          )
        }
      >
        <Reasoning
          text={(() => {
            const content = (part() as Extract<ViewPart, { kind: "reasoning" }>).content;
            return content.kind === "text" ? content.text : content.kind === "redacted" ? "（思考内容已脱敏）" : "";
          })()}
        />
      </If>
      <If when={part().kind === "tool"}>
        <ToolCard runtime={viewRuntime()} part={part() as ToolPart} turnDiff={turnDiff(props.turnId)} />
      </If>
      <If when={part().kind === "notice"}>
        <Text class="text-[12px] text-ink-3">{noticeText((part() as Extract<ViewPart, { kind: "notice" }>).notice)}</Text>
      </If>
    </View>
  );
}

function Turn(props: { turn: ViewTurn; showContext: boolean; isLatestTurn: boolean }) {
  const outcome = () => props.turn.outcome;
  const toolCount = () => countTurnTools(props.turn);
  const showActiveThinking = () => props.isLatestTurn && isRunning() && outcome() === undefined;

  const metaLine = () => {
    const pieces: string[] = [];
    if (toolCount() > 0) pieces.push(`${toolCount()} 个工具调用`);
    if (props.showContext) {
      const ctx = sessionView().context;
      if (ctx && ctx.tokens !== null) {
        const used = formatTokens(ctx.tokens);
        const total = ctx.contextWindow ? formatTokens(ctx.contextWindow) : "—";
        pieces.push(`上下文 ${used} / ${total}`);
      }
    }
    return pieces.join(" · ");
  };

  const outcomeLabel = () => {
    const kind = outcome()?.kind;
    if (kind === "aborted") return "回合已中止";
    if (kind === "failed") return "回合失败";
    return kind ? `回合结束：${kind}` : "";
  };

  return (
    <View class="gap-2.5">
      <Each of={props.turn.sections} key="index">
        {(section) => {
          const segments = (): StreamSegment[] => groupSectionParts(viewRuntime(), section().parts);
          return (
            <View class={section().agentPath.length > 0 ? "gap-2.5 border-l-2 border-line-strong pl-3" : "gap-2.5"}>
              <If when={section().agentPath.length > 0}>
                <Text class="text-[11.5px] text-ink-3">{`子代理 ${section().agentPath.join(" › ")}`}</Text>
              </If>
              <Each of={segments()} key="index">
                {(seg) => (
                  <View>
                    <If when={seg().kind === "read_group"}>
                      <ReadGroupChip
                        cards={(seg() as Extract<StreamSegment, { kind: "read_group" }>).cards as readonly ToolCardModel[]}
                      />
                    </If>
                    <If when={seg().kind === "part"}>
                      <Part part={(seg() as Extract<StreamSegment, { kind: "part" }>).part} turnId={props.turn.id} />
                    </If>
                  </View>
                )}
              </Each>
            </View>
          );
        }}
      </Each>

      <If when={showActiveThinking()}>
        <View class="flex-row items-center gap-2 pt-0.5" testID="active-thinking">
          <LoaderDots size="md" />
          <Text class="text-[12.5px] text-ink-2">{`思考中 · ${thinkingSeconds()}s`}</Text>
        </View>
      </If>

      <If when={outcome() !== undefined && outcome()?.kind !== "completed"}>
        <Text class="text-[12px] text-red" testID="turn-outcome-error">
          {outcomeLabel()}
        </Text>
      </If>

      <If when={outcome() !== undefined && metaLine().length > 0}>
        <Text class="text-[11.5px] text-ink-3" testID="turn-meta">
          {metaLine()}
        </Text>
      </If>
    </View>
  );
}

function InputBubble(props: { message: Extract<ViewMessage, { kind: "input" }> }) {
  const input = () => props.message.input;
  const hidden = () => {
    const inp = input();
    if (inp.state === "withdrawn") return true;
    if (inp.inputId && queuedInputIds().has(inp.inputId)) return true;
    return false;
  };
  return (
    <If when={!hidden()}>
      <View class="max-w-[78%] self-end items-end gap-1.5" testID="user-message">
        <If when={(input().images ?? []).length > 0}>
          <View class="flex-row flex-wrap justify-end gap-1.5">
            <Each of={input().images ?? []} key="index">
              {(img) => (
                <View class="relative w-[120px] h-[76px] rounded-[10px] border border-line bg-inset overflow-hidden">
                  <Image src={img().path} style={{ width: 120, height: 76, objectFit: "cover" }} />
                  <View class="absolute bottom-1 left-1.5 right-1.5 px-1.5 py-0.5 rounded-[4px] bg-surface/90">
                    <Text class="font-mono text-[10px] text-ink-2 line-clamp-1">{basenameOf(img().path)}</Text>
                  </View>
                </View>
              )}
            </Each>
          </View>
        </If>
        <View class="bg-hover-2 px-[13px] py-[9px] rounded-tl-[14px] rounded-tr-[14px] rounded-bl-[14px] rounded-br-[4px]">
          <Text class="text-[13.5px] leading-[1.5] text-ink">{input().input}</Text>
        </View>
        <If when={input().state !== "accepted" && input().state !== "pending"}>
          <Text class="text-[11px] text-ink-3">{`${input().state}${input().reason ? ` (${input().reason})` : ""}`}</Text>
        </If>
      </View>
    </If>
  );
}

export function Message(props: { message: ViewMessage; isLatestTurn?: boolean; showContext?: boolean }) {
  const m = () => props.message;
  return (
    <View>
      <If when={m().kind === "input"}>
        <InputBubble message={m() as Extract<ViewMessage, { kind: "input" }>} />
      </If>
      <If when={m().kind === "turn" || m().kind === "activity"}>
        <Turn
          turn={m() as ViewTurn}
          isLatestTurn={props.isLatestTurn ?? false}
          showContext={props.showContext ?? false}
        />
      </If>
      <If when={m().kind === "notice"}>
        <Text class="self-center text-[11.5px] text-ink-3">
          {noticeText((m() as Extract<ViewMessage, { kind: "notice" }>).notice)}
        </Text>
      </If>
    </View>
  );
}
