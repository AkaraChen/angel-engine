/**
 * The message stream of a session: its inputs, turns (text, reasoning, tool
 * cards) and notices, as oar's `SessionView` has them.
 */
import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ViewMessage, ViewPart, ViewTurn } from "@botiverse/oar/browser";
import { noticeText } from "@botiverse/oar/observe";
import type { ToolPart } from "@angel-engine/view";
import { turnDiff, viewRuntime } from "../store";
import { ToolCard } from "./ToolCard";

function Reasoning(props: { text: string }) {
  const open = signal(false);
  return (
    <Button class="gap-1 rounded-md border-l-2 border-border pl-2" onPress={() => open.set(!open())}>
      <Text class={!open() ? "text-xs italic text-muted-foreground line-clamp-2" : "text-xs italic text-muted-foreground"}>
        {`Thinking: ${props.text}`}
      </Text>
    </Button>
  );
}

function Part(props: { part: ViewPart; turnId: string }) {
  const part = () => props.part;
  return (
    <View>
      <If when={part().kind === "text"}>
        <Text class="text-sm text-foreground" testID="assistant-text">
          {(part() as { text: string }).text}
        </Text>
      </If>
      <If when={part().kind === "reasoning" && (part() as Extract<ViewPart, { kind: "reasoning" }>).content.kind !== "empty" && !((part() as Extract<ViewPart, { kind: "reasoning" }>).content.kind === "text" && ((part() as { content: { text: string } }).content.text.trim() === ""))}>
        <Reasoning
          text={(() => {
            const content = (part() as Extract<ViewPart, { kind: "reasoning" }>).content;
            return content.kind === "text" ? content.text : content.kind === "redacted" ? "(redacted)" : "";
          })()}
        />
      </If>
      <If when={part().kind === "tool"}>
        <ToolCard runtime={viewRuntime()} part={part() as ToolPart} turnDiff={turnDiff(props.turnId)} />
      </If>
      <If when={part().kind === "notice"}>
        <Text class="text-xs text-muted-foreground">{noticeText((part() as Extract<ViewPart, { kind: "notice" }>).notice)}</Text>
      </If>
    </View>
  );
}

function Turn(props: { turn: ViewTurn }) {
  const outcome = () => props.turn.outcome;
  return (
    <View class="gap-2">
      <Each of={props.turn.sections} key="index">
        {(section) => (
          <View class={section().agentPath.length > 0 ? "gap-2 border-l-2 border-border pl-3" : "gap-2"}>
            <If when={section().agentPath.length > 0}>
              <Text class="text-xs text-muted-foreground">{`subagent ${section().agentPath.join(" › ")}`}</Text>
            </If>
            <Each of={section().parts} key="index">
              {(part) => <Part part={part()} turnId={props.turn.id} />}
            </Each>
          </View>
        )}
      </Each>
      <If when={outcome() && outcome()?.kind !== "completed"}>
        <Text class="text-xs text-destructive">{`turn ${outcome()?.kind ?? ""}`}</Text>
      </If>
    </View>
  );
}

function Input(props: { message: Extract<ViewMessage, { kind: "input" }> }) {
  const input = () => props.message.input;
  return (
    <View class="max-w-[80%] gap-1 self-end rounded-lg bg-primary px-3 py-2" testID="user-message">
      <Text class="text-sm text-primary-foreground">
        {input().input}
      </Text>
      <If when={(input().images ?? []).length > 0}>
        <Text class="text-xs text-primary-foreground/80">{`${input().images?.length ?? 0} image(s)`}</Text>
      </If>
      <If when={input().state !== "accepted" && input().state !== "pending"}>
        <Text class="text-xs text-primary-foreground/80">{`${input().state}${input().reason ? ` (${input().reason})` : ""}`}</Text>
      </If>
    </View>
  );
}

export function Message(props: { message: ViewMessage }) {
  const m = () => props.message;
  return (
    <View>
      <If when={m().kind === "input"}>
        <Input message={m() as Extract<ViewMessage, { kind: "input" }>} />
      </If>
      <If when={m().kind === "turn" || m().kind === "activity"}>
        <Turn turn={m() as ViewTurn} />
      </If>
      <If when={m().kind === "notice"}>
        <Text class="self-center text-xs text-muted-foreground">{noticeText((m() as Extract<ViewMessage, { kind: "notice" }>).notice)}</Text>
      </If>
    </View>
  );
}
