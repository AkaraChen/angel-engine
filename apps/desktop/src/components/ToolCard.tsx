/**
 * A tool call as a card. `classifyTool` (through `toolCard`) decides the
 * shape: a command (its command line, output and exit), a file read, an edit
 * (its diff, from the tool's input, else the turn's `git diff`), a search, or
 * anything else (its name, input and output).
 */
import { signal, Text, View } from "nsh";
import { Button, DiffView } from "nsh/base";
import type { ToolCard as Card, ToolPart } from "@angel-engine/view";
import { toolCard } from "@angel-engine/view";

const KIND_LABEL: Record<string, string> = {
  run_command: "Command",
  read_file: "Read",
  edit_file: "Edit",
  search: "Search",
  web: "Web",
  fetch: "Fetch",
  subagent: "Agent",
  mcp: "MCP",
  wait: "Wait",
  other: "Tool",
};

const MAX_LINES = 14;
const ROW = 20;

/** A DiffView draws its rows in the room it is given: room for the changed lines, up to 360 points. */
function diffHeight(lines: number): number {
  return Math.min(Math.max(lines, 2) * ROW + 8, 360);
}
const lineCount = (text: string) => text.split("\n").length;

function tail(text: string, all: boolean): { text: string; hidden: number } {
  const lines = text.replace(/\n$/, "").split("\n");
  if (all || lines.length <= MAX_LINES) return { text: lines.join("\n"), hidden: 0 };
  return { text: lines.slice(-MAX_LINES).join("\n"), hidden: lines.length - MAX_LINES };
}

function statusText(card: Card): string {
  if (card.running) return "running…";
  if (card.kind === "run_command") {
    if (card.exitCode !== undefined && card.exitCode !== null) return `exit ${card.exitCode}`;
    // Claude reports no exit status for its commands: the result is all there is.
    return card.result === "ok" ? "ok" : card.result;
  }
  return card.result;
}

function Output(props: { text: string }) {
  const all = signal(false);
  return (
    <If when={props.text.length > 0}>
      <View class="gap-1 rounded-md bg-muted px-2 py-1">
        <Text class="font-mono text-xs text-foreground">
          {tail(props.text, all()).text}
        </Text>
        <If when={tail(props.text, all()).hidden > 0}>
          <Button class="self-start" onPress={() => all.set(true)}>
            <Text class="text-xs text-muted-foreground">{`show ${tail(props.text, false).hidden} more lines`}</Text>
          </Button>
        </If>
      </View>
    </If>
  );
}

function Diff(props: { card: Card; fallback: string | undefined }) {
  return (
    <View class="gap-1">
      <Each of={props.card.edits} key="index">
        {(edit) => (
          <View class="overflow-hidden rounded-md border border-border">
            {edit().kind === "patch" ? (
              <DiffView
                style={{ height: diffHeight(lineCount((edit() as { patch: string }).patch)) }}
                patch={(edit() as { patch: string }).patch}
                layout="unified"
                fontSize={12}
                lineHeight={ROW}
              />
            ) : (
              <DiffView
                style={{
                  height: diffHeight(lineCount((edit() as { oldText: string }).oldText) + lineCount((edit() as { newText: string }).newText)),
                }}
                lineHeight={ROW}
                oldValue={(edit() as { oldText: string }).oldText}
                newValue={(edit() as { newText: string }).newText}
                language={(edit() as { path?: string }).path ?? null}
                layout="unified"
                fontSize={12}
              />
            )}
          </View>
        )}
      </Each>
      <If when={props.card.edits.length === 0 && props.fallback}>
        <View class="gap-1">
          <Text class="text-xs text-muted-foreground">git diff after this turn (the tool's input names no edit we can read)</Text>
          <View class="overflow-hidden rounded-md border border-border">
            <DiffView style={{ height: diffHeight(lineCount(props.fallback ?? "")) }} patch={props.fallback ?? ""} layout="unified" fontSize={12} lineHeight={ROW} />
          </View>
        </View>
      </If>
    </View>
  );
}

export function ToolCard(props: { runtime: string; part: ToolPart; turnDiff: string | undefined }) {
  const card = () => toolCard(props.runtime, props.part);
  const open = signal(true);
  return (
    <View class="gap-2 rounded-lg border border-border bg-card px-3 py-2" testID="tool-card">
      <Button class="flex-row items-center gap-2" onPress={() => open.set(!open())}>
        <Text class="text-xs font-semibold text-primary">{KIND_LABEL[card().kind] ?? card().kind}</Text>
        <Text class="flex-1 text-sm text-card-foreground line-clamp-1">
          {card().title}
        </Text>
        <Text class={card().result === "failed" ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{statusText(card())}</Text>
      </Button>
      <If when={open()}>
        <View class="gap-2">
          <If when={card().kind === "run_command"}>
            <Text class="font-mono text-xs text-foreground">{`$ ${card().command ?? card().title}`}</Text>
            <Output text={card().output} />
          </If>
          <If when={card().kind === "edit_file"}>
            <Diff card={card()} fallback={props.turnDiff} />
          </If>
          <If when={card().kind === "read_file" || card().kind === "search"}>
            <If when={card().detail && card().detail !== card().title}>
              <Text class="font-mono text-xs text-muted-foreground">{card().detail ?? ""}</Text>
            </If>
          </If>
          <If when={card().kind !== "run_command" && card().kind !== "edit_file" && card().kind !== "read_file" && card().kind !== "search"}>
            <Text class="font-mono text-xs text-muted-foreground line-clamp-4">
              {props.part.input ?? ""}
            </Text>
            <Output text={card().output} />
          </If>
        </View>
      </If>
    </View>
  );
}
