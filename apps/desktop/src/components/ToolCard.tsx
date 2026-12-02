/**
 * Tool call cards and read-file merge chips matching the reference UI:
 * - Consecutive `read_file` calls collapse into one compact pill (`读取 N 个文件 · ...`)
 * - Command cards show `$ command`, monospace output, and exit/ok badge
 * - Edit cards show filename + `+N` / `−M` badges + unified colored `DiffView`
 */
import { signal, Text, View } from "nsh";
import { Button, Collapsible, DiffView, Tooltip } from "nsh/base";
import type { ToolCard as Card, ToolPart } from "@angel-engine/view";
import { toolCard } from "@angel-engine/view";
import { diffStats } from "../lib/diff-stats";
import { basenameOf } from "../lib/format";
import { Icon } from "./Icons";

const MAX_LINES = 14;
const ROW = 20;

function lineCount(text: string): number {
  if (!text) return 0;
  return text.replace(/\n$/, "").split("\n").length;
}

function estimateUnifiedRows(oldText: string, newText: string): number {
  const oldLines = oldText.length === 0 ? [] : oldText.replace(/\n$/, "").split("\n");
  const newLines = newText.length === 0 ? [] : newText.replace(/\n$/, "").split("\n");
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }
  const changed = (oldLines.length - prefix - suffix) + (newLines.length - prefix - suffix);
  const context = Math.min(prefix, 3) + Math.min(suffix, 3);
  const sep = (prefix > 3 ? 1 : 0) + (suffix > 3 ? 1 : 0);
  return Math.max(changed + context + sep, 1);
}

function estimatePatchRows(patch: string): number {
  let rows = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff ") || line.startsWith("index ") || line.startsWith("--- ") || line.startsWith("+++ ")) continue;
    rows++;
  }
  return Math.max(rows, 2);
}

function diffHeight(rows: number): number {
  return Math.min(Math.max(rows, 1) * ROW + 8, 360);
}

function tail(text: string, all: boolean): { text: string; hidden: number } {
  const lines = text.replace(/\n$/, "").split("\n");
  if (all || lines.length <= MAX_LINES) return { text: lines.join("\n"), hidden: 0 };
  return { text: lines.slice(-MAX_LINES).join("\n"), hidden: lines.length - MAX_LINES };
}

function statusPill(card: Card): { label: string; badgeClass: string; textClass: string } {
  if (card.running) {
    return { label: "运行中…", badgeClass: "bg-accent-tint", textClass: "text-accent-ink" };
  }
  if (card.kind === "run_command" && card.exitCode !== undefined && card.exitCode !== null) {
    const failed = card.exitCode !== 0 || card.result === "failed";
    return {
      label: `exit: ${card.exitCode}`,
      badgeClass: failed ? "bg-red-tint" : "bg-green-tint",
      textClass: failed ? "text-red" : "text-green",
    };
  }
  if (card.result === "ok") {
    return { label: "ok", badgeClass: "bg-green-tint", textClass: "text-green" };
  }
  if (card.result === "failed") {
    return { label: "失败", badgeClass: "bg-red-tint", textClass: "text-red" };
  }
  return { label: "已结束", badgeClass: "bg-hover-2", textClass: "text-ink-2" };
}

function Output(props: { text: string }) {
  const all = signal(false);
  return (
    <If when={props.text.length > 0}>
      <View class="gap-1">
        <Text class="font-mono text-[11.5px] leading-[1.65] text-ink-2">
          {tail(props.text, all()).text}
        </Text>
        <If when={tail(props.text, all()).hidden > 0}>
          <Button class="self-start py-0.5" onPress={() => all.set(true)}>
            <Text class="text-[11px] text-ink-3">{`展开剩余 ${tail(props.text, false).hidden} 行`}</Text>
          </Button>
        </If>
      </View>
    </If>
  );
}

function DiffBody(props: { card: Card; fallback: string | undefined }) {
  return (
    <View>
      <Each of={props.card.edits} key="index">
        {(edit) => (
          <View class="overflow-hidden">
            {edit().kind === "patch" ? (
              <DiffView
                style={{ height: diffHeight(estimatePatchRows((edit() as { patch: string }).patch)) }}
                patch={(edit() as { patch: string }).patch}
                layout="unified"
                indicators="classic"
                fontSize={11.5}
                lineHeight={ROW}
                classes={{
                  lineAdded: "bg-add-bg",
                  lineDeleted: "bg-del-bg",
                  indicatorAdded: "text-green",
                  indicatorDeleted: "text-red",
                  separator: "bg-inset text-ink-3",
                }}
              />
            ) : (
              <DiffView
                style={{
                  height: diffHeight(
                    estimateUnifiedRows(
                      (edit() as { oldText: string }).oldText,
                      (edit() as { newText: string }).newText,
                    ),
                  ),
                }}
                lineHeight={ROW}
                oldValue={(edit() as { oldText: string }).oldText}
                newValue={(edit() as { newText: string }).newText}
                language={(edit() as { path?: string }).path ?? null}
                layout="unified"
                indicators="classic"
                lineNumbers={false}
                fontSize={11.5}
                classes={{
                  lineAdded: "bg-add-bg",
                  lineDeleted: "bg-del-bg",
                  indicatorAdded: "text-green",
                  indicatorDeleted: "text-red",
                  separator: "bg-inset text-ink-3",
                }}
              />
            )}
          </View>
        )}
      </Each>
      <If when={props.card.edits.length === 0 && props.fallback}>
        <View class="gap-1">
          <View class="px-3 py-1 bg-inset">
            <Text class="text-[11px] text-ink-3">来自本回合 git diff</Text>
          </View>
          <DiffView
            style={{ height: diffHeight(estimatePatchRows(props.fallback ?? "")) }}
            patch={props.fallback ?? ""}
            layout="unified"
            indicators="classic"
            fontSize={11.5}
            lineHeight={ROW}
            classes={{
              lineAdded: "bg-add-bg",
              lineDeleted: "bg-del-bg",
              indicatorAdded: "text-green",
              indicatorDeleted: "text-red",
              separator: "bg-inset text-ink-3",
            }}
          />
        </View>
      </If>
    </View>
  );
}

export function ReadGroupChip(props: { cards: readonly Card[] }) {
  const open = signal(false);
  const fileNames = () =>
    props.cards.map((c) => {
      const p = c.paths[0] ?? c.title;
      return basenameOf(p);
    });
  const anyRunning = () => props.cards.some((c) => c.running);
  const anyFailed = () => props.cards.some((c) => c.result === "failed");

  return (
    <Collapsible
      open={open()}
      content={
        <View class="mt-1.5 rounded-[10px] bg-surface border border-line shadow-card px-3 py-2 gap-1" testID="read-group-detail">
          <Each of={props.cards} key="index">
            {(c) => (
              <View class="flex-row items-center gap-2">
                <Icon name="file" size={12} color="ink-3" />
                <Text class="flex-1 font-mono text-[11.5px] text-ink-2 line-clamp-1">{c().paths[0] ?? c().title}</Text>
                <Text class={c().result === "failed" ? "text-[11px] text-red" : "text-[11px] text-green"}>
                  {c().running ? "读取中…" : c().result === "failed" ? "失败" : "ok"}
                </Text>
              </View>
            )}
          </Each>
        </View>
      }
    >
      <Button
        testID="read-group-chip"
        class="self-start h-[26px] pl-[7px] pr-[9px] rounded-[6px] bg-surface border border-line-strong shadow-btn flex-row items-center gap-1.5 hover:bg-hover"
        onPress={() => open.set(!open())}
      >
        <Icon name="eye" size={13} color={anyFailed() ? "red" : "ink-2"} />
        <Text class="text-[12px] text-ink-2">
          {anyRunning() ? `正在读取 ${props.cards.length} 个文件` : `读取 ${props.cards.length} 个文件 · `}
        </Text>
        <Text class="font-mono text-[11.5px] text-ink line-clamp-1">{fileNames().join(", ")}</Text>
      </Button>
    </Collapsible>
  );
}

export function ToolCard(props: { runtime: string; part: ToolPart; turnDiff: string | undefined }) {
  const card = () => toolCard(props.runtime, props.part);
  const open = signal(true);

  const cmdText = () => card().command ?? card().title;
  const cmdTitle = () => (card().command && card().title && card().title !== card().command ? card().title : null);
  const badge = () => statusPill(card());
  const editStats = () => diffStats(card().edits, card().edits.length === 0 ? props.turnDiff : undefined);
  const editPath = () => card().paths[0] ?? card().title;

  return (
    <View>
      <If when={card().kind === "search"}>
        <Collapsible
          open={open()}
          content={
            <If when={card().output.length > 0 || (card().detail !== undefined && card().detail !== card().title)}>
              <View class="mt-1.5 rounded-[10px] bg-surface border border-line shadow-card px-3 py-2 gap-1">
                <If when={card().detail && card().detail !== card().title}>
                  <Text class="font-mono text-[11.5px] text-ink-2">{card().detail ?? ""}</Text>
                </If>
                <Output text={card().output} />
              </View>
            </If>
          }
        >
          <Button
            testID="tool-card"
            class="self-start h-[26px] pl-[7px] pr-[9px] rounded-[6px] bg-surface border border-line-strong shadow-btn flex-row items-center gap-1.5 hover:bg-hover"
            onPress={() => open.set(!open())}
          >
            <Icon name="search" size={13} color="ink-2" />
            <Text class="text-[12px] text-ink-2">搜索</Text>
            <Text class="font-mono text-[11.5px] text-ink line-clamp-1">{card().title}</Text>
          </Button>
        </Collapsible>
      </If>

      <If when={card().kind === "run_command"}>
        <View testID="tool-card" class="rounded-[10px] bg-surface border border-line shadow-card overflow-hidden">
          <Collapsible
            open={open()}
            content={
              <View class="bg-inset px-3 py-2.5 gap-1">
                <Text class="font-mono text-[11.5px] text-ink">
                  <Text class="text-ink-3">$ </Text>
                  {cmdText()}
                </Text>
                <Output text={card().output} />
                <If when={!card().running && card().output.length === 0}>
                  <Text class={card().result === "failed" ? "font-mono text-[11.5px] text-red" : "font-mono text-[11.5px] text-green"}>
                    {card().exitCode !== undefined && card().exitCode !== null ? `exit: ${card().exitCode}` : card().result}
                  </Text>
                </If>
              </View>
            }
          >
            <Button
              testID={card().result === "failed" ? "cmd-head:failed" : card().running ? "cmd-head:running" : "cmd-head:ok"}
              class={
                open()
                  ? "flex-row items-center gap-2 h-[36px] pl-3 pr-2.5 bg-surface border-b border-line"
                  : "flex-row items-center gap-2 h-[36px] pl-3 pr-2.5 bg-surface"
              }
              onPress={() => open.set(!open())}
            >
              <Icon name="term" size={14} color="ink-2" />
              <Text class="font-mono text-[11.5px] text-ink line-clamp-1 shrink">{cmdText()}</Text>
              <If when={cmdTitle() !== null}>
                <Text class="text-[11.5px] text-ink-3 line-clamp-1 shrink">{cmdTitle() ?? ""}</Text>
              </If>
              <View class="flex-1" />
              <View class={`h-[18px] px-1.5 rounded-[5px] items-center justify-center ${badge().badgeClass}`}>
                <Text class={`font-mono text-[10.5px] font-semibold ${badge().textClass}`}>{badge().label}</Text>
              </View>
              <Icon name="chev" size={14} color="ink-2" rotateDeg={open() ? 0 : -90} />
            </Button>
          </Collapsible>
        </View>
      </If>

      <If when={card().kind === "edit_file"}>
        <View testID="tool-card" class="rounded-[10px] bg-surface border border-line shadow-card overflow-hidden">
          <Collapsible
            open={open()}
            content={<DiffBody card={card()} fallback={props.turnDiff} />}
          >
            <Button
              testID="edit-head"
              class={
                open()
                  ? "flex-row items-center gap-2 h-[36px] pl-3 pr-2.5 bg-surface border-b border-line"
                  : "flex-row items-center gap-2 h-[36px] pl-3 pr-2.5 bg-surface"
              }
              onPress={() => open.set(!open())}
              tooltip={
                <Tooltip class="rounded-[6px] bg-tooltip-bg px-2 py-1 shadow-overlay">
                  <Text class="font-mono text-[11px] text-tooltip-fg">{editPath()}</Text>
                </Tooltip>
              }
            >
              <Icon name="edit" size={14} color="ink-2" />
              <Text class="font-mono text-[11.5px] text-ink line-clamp-1 shrink">{basenameOf(editPath())}</Text>
              <If when={editStats().added > 0}>
                <View class="h-[18px] px-1.5 rounded-[5px] bg-green-tint items-center justify-center">
                  <Text class="font-mono text-[10.5px] font-semibold text-green">{`+${editStats().added}`}</Text>
                </View>
              </If>
              <If when={editStats().deleted > 0}>
                <View class="h-[18px] px-1.5 rounded-[5px] bg-red-tint items-center justify-center">
                  <Text class="font-mono text-[10.5px] font-semibold text-red">{`−${editStats().deleted}`}</Text>
                </View>
              </If>
              <View class="flex-1" />
              <If when={card().result === "failed"}>
                <View class="h-[18px] px-1.5 rounded-[5px] bg-red-tint items-center justify-center">
                  <Text class="text-[10.5px] font-semibold text-red">失败</Text>
                </View>
              </If>
              <Icon name="chev" size={14} color="ink-2" rotateDeg={open() ? 0 : -90} />
            </Button>
          </Collapsible>
        </View>
      </If>

      <If when={card().kind !== "search" && card().kind !== "run_command" && card().kind !== "edit_file"}>
        <View testID="tool-card" class="rounded-[10px] bg-surface border border-line shadow-card overflow-hidden">
          <Collapsible
            open={open()}
            content={
              <View class="bg-inset px-3 py-2 gap-1">
                <If when={Boolean(props.part.input)}>
                  <Text class="font-mono text-[11.5px] text-ink-2 line-clamp-4">{props.part.input ?? ""}</Text>
                </If>
                <Output text={card().output} />
              </View>
            }
          >
            <Button
              class={
                open()
                  ? "flex-row items-center gap-2 h-[36px] pl-3 pr-2.5 bg-surface border-b border-line"
                  : "flex-row items-center gap-2 h-[36px] pl-3 pr-2.5 bg-surface"
              }
              onPress={() => open.set(!open())}
            >
              <Icon name="file" size={14} color="ink-2" />
              <Text class="text-[12px] font-medium text-ink line-clamp-1 shrink">{card().title}</Text>
              <View class="flex-1" />
              <View class={`h-[18px] px-1.5 rounded-[5px] items-center justify-center ${badge().badgeClass}`}>
                <Text class={`font-mono text-[10.5px] font-semibold ${badge().textClass}`}>{badge().label}</Text>
              </View>
              <Icon name="chev" size={14} color="ink-2" rotateDeg={open() ? 0 : -90} />
            </Button>
          </Collapsible>
        </View>
      </If>
    </View>
  );
}
