/**
 * Agent & model switcher popover: shows Claude Code, Codex, and a sub-page for
 * additional runtimes ("更多 agent"). Driven by live `runtime.list` & `runtime.models`
 * while displaying uninstalled runtimes clearly as disabled.
 */
import { signal, Text, View } from "nsh";
import { Button, Popover } from "nsh/base";
import type { ListModelsResult } from "@botiverse/oar/browser";

type ModelInfo = Extract<ListModelsResult, { kind: "ok" }>["models"][number];
import { modelDisplayName, runtimeDisplayName } from "../lib/format";
import {
  activeModelMenu,
  allModelsByRuntime,
  currentSession,
  runtimeList,
  selectedModel,
  selectedRuntime,
  selectRuntime,
  selectRuntimeAndModel,
  sessionView,
  setActiveModelMenu,
  viewRuntime,
  type ModelMenuAnchor,
} from "../store";
import { Icon, RuntimeBadge } from "./Icons";

const PRIMARY_CLAUDE_IDS = ["sonnet", "opus", "haiku"];
const REFERENCE_CODEX_MODELS = ["GPT-6-Luna", "GPT-5.6-Terra", "GPT-5.6-Luna"];

function shortClaudeLabel(model: ModelInfo): string {
  if (model.id === "sonnet") return "Sonnet";
  if (model.id === "opus") return "Opus";
  if (model.id === "haiku") return "Haiku";
  return model.displayName ?? model.id;
}

function claudePrimaryModels(models: readonly ModelInfo[]): { primary: ModelInfo[]; extra: ModelInfo[] } {
  const byId = new Map(models.map((m) => [m.id, m]));
  const primary: ModelInfo[] = [];
  for (const id of PRIMARY_CLAUDE_IDS) {
    const found = byId.get(id);
    if (found) primary.push(found);
  }
  if (primary.length === 0) {
    return { primary: models.slice(0, 3), extra: models.slice(3) };
  }
  const primarySet = new Set(primary.map((m) => m.id));
  const extra = models.filter((m) => !primarySet.has(m.id) && m.id !== "default");
  return { primary, extra };
}

function availabilityTag(kind: string): string {
  if (kind === "available") return "可用";
  if (kind === "unsupported") return "版本过低";
  return "未安装";
}

export function ModelPopover(props: {
  anchorId: ModelMenuAnchor;
  triggerTestID: string;
  variant?: "chip" | "ghost";
  placement?: "top" | "bottom";
  align?: "start" | "end";
}) {
  const showMore = signal(false);
  const showAllClaude = signal(false);

  const open = () => activeModelMenu() === props.anchorId;
  const setOpen = (next: boolean) => {
    if (next) {
      showMore.set(false);
      showAllClaude.set(false);
    }
    setActiveModelMenu(next ? props.anchorId : null);
  };

  const inChatSession = () => props.anchorId !== "empty" && currentSession() !== null;
  const activeRtId = () => {
    const sess = currentSession();
    return inChatSession() && sess ? sess.runtime : (selectedRuntime() ?? viewRuntime());
  };
  const activeModelId = () => {
    const sess = currentSession();
    if (inChatSession() && sess) {
      return sess.model ?? sessionView().model ?? selectedModel();
    }
    return selectedModel();
  };
  const triggerText = () => {
    const rtId = activeRtId();
    if (!rtId) return "选择 Agent";
    const rtName = runtimeDisplayName(rtId, runtimeList());
    const modelName = modelDisplayName(rtId, activeModelId(), allModelsByRuntime());
    return modelName ? `${rtName} · ${modelName}` : rtName;
  };

  const claudeRuntime = () => runtimeList().find((r) => r.id === "claude");
  const claudeAvailable = () => claudeRuntime()?.installation.kind === "available";
  const claudeModelsResult = () => allModelsByRuntime()["claude"];
  const claudeSplit = () => {
    const res = claudeModelsResult();
    if (res?.kind !== "ok") return { primary: [] as ModelInfo[], extra: [] as ModelInfo[] };
    return claudePrimaryModels(res.models);
  };

  const codexRuntime = () => runtimeList().find((r) => r.id === "codex");
  const codexAvailable = () => codexRuntime()?.installation.kind === "available";
  const codexModelsResult = () => allModelsByRuntime()["codex"];

  const otherRuntimes = () => {
    const priority = ["opencode", "kimi", "scripted", "gemini", "antigravity", "pi", "grok"];
    const others = runtimeList().filter((r) => r.id !== "claude" && r.id !== "codex");
    return [...others].sort((a, b) => {
      const aAvail = a.installation.kind === "available" ? 0 : 1;
      const bAvail = b.installation.kind === "available" ? 0 : 1;
      if (aAvail !== bAvail) return aAvail - bAvail;
      const aPrio = priority.indexOf(a.id);
      const bPrio = priority.indexOf(b.id);
      const ap = aPrio === -1 ? 99 : aPrio;
      const bp = bPrio === -1 ? 99 : bPrio;
      return ap !== bp ? ap - bp : a.brand.name.localeCompare(b.brand.name);
    });
  };

  const pickModel = (rId: string, mId: string | null) => {
    setOpen(false);
    void selectRuntimeAndModel(rId, mId);
  };

  const pickRuntime = (rId: string) => {
    setOpen(false);
    void selectRuntime(rId);
  };

  const triggerClass = () =>
    props.variant === "chip"
      ? "h-[26px] px-[9px] rounded-[8px] bg-surface border border-line-strong shadow-btn flex-row items-center gap-1.5 hover:bg-hover"
      : "h-[28px] px-2 rounded-[8px] flex-row items-center gap-1.5 hover:bg-hover-2";

  return (
    <Popover
      open={open()}
      onOpenChange={(e) => setOpen(e.open)}
      placement={props.placement ?? "bottom"}
      align={props.align ?? "end"}
      offset={6}
      margin={8}
      closeOnEscape
      closeOnPressOutside
      popupClass="w-[248px] rounded-[10px] bg-surface border border-line shadow-overlay p-[5px]"
      trigger={
        <View testID={props.triggerTestID} class={triggerClass()}>
          <Text class="text-[12px] font-medium text-ink-2 line-clamp-1">{triggerText()}</Text>
          <Icon name="chev" size={12} color="ink-2" />
        </View>
      }
    >
      <View testID="model-menu" class="gap-0.5">
        <If when={!showMore()}>
          <View class="gap-0.5">
            {/* Claude Code section */}
            <View class="flex-row items-center justify-between px-2 pt-1.5 pb-1">
              <Text class="text-[11px] font-semibold text-ink-3">Claude Code</Text>
              <If when={claudeRuntime() !== undefined && !claudeAvailable()}>
                <Text class="text-[10.5px] text-ink-3">未安装</Text>
              </If>
            </View>
            <If when={claudeAvailable() && claudeModelsResult()?.kind === "ok"}>
              <Each of={claudeSplit().primary} key={(m) => m.id}>
                {(m) => {
                  const isSel = () => activeRtId() === "claude" && (activeModelId() === m().id || (activeModelId() === null && m().id === "sonnet"));
                  return (
                    <Button
                      testID={`menu-model:claude:${m().id}`}
                      disabled={m().disabled !== undefined}
                      class="h-[30px] px-2 rounded-[6px] flex-row items-center gap-2 hover:bg-hover-2 disabled:opacity-45"
                      onPress={() => pickModel("claude", m().id)}
                    >
                      <Text class="flex-1 text-[12.5px] text-ink">{shortClaudeLabel(m())}</Text>
                      <If when={isSel()}>
                        <Icon name="check" size={13} color="ink" />
                      </If>
                    </Button>
                  );
                }}
              </Each>
              <If when={claudeSplit().extra.length > 0 && !showAllClaude()}>
                <Button
                  class="h-[26px] px-2 rounded-[6px] flex-row items-center hover:bg-hover-2"
                  onPress={() => showAllClaude.set(true)}
                >
                  <Text class="text-[11.5px] text-ink-3">{`展开其余 ${claudeSplit().extra.length} 个模型…`}</Text>
                </Button>
              </If>
              <If when={showAllClaude()}>
                <Each of={claudeSplit().extra} key={(m) => m.id}>
                  {(m) => {
                    const isSel = () => activeRtId() === "claude" && activeModelId() === m().id;
                    return (
                      <Button
                        testID={`menu-model:claude:${m().id}`}
                        disabled={m().disabled !== undefined}
                        class="h-[28px] px-2 rounded-[6px] flex-row items-center gap-2 hover:bg-hover-2 disabled:opacity-45"
                        onPress={() => pickModel("claude", m().id)}
                      >
                        <Text class="flex-1 text-[12px] text-ink-2 line-clamp-1">{m().displayName ?? m().id}</Text>
                        <If when={isSel()}>
                          <Icon name="check" size={13} color="ink" />
                        </If>
                      </Button>
                    );
                  }}
                </Each>
              </If>
            </If>
            <If when={!claudeAvailable() || claudeModelsResult()?.kind !== "ok"}>
              <Each of={["Sonnet", "Opus", "Haiku"]}>
                {(label) => (
                  <Button
                    disabled={!claudeAvailable()}
                    class="h-[30px] px-2 rounded-[6px] flex-row items-center gap-2 hover:bg-hover-2 disabled:opacity-45"
                    onPress={() => pickModel("claude", label().toLowerCase())}
                  >
                    <Text class="flex-1 text-[12.5px] text-ink">{label()}</Text>
                  </Button>
                )}
              </Each>
            </If>

            <View class="h-px bg-line my-1 mx-0.5" />

            {/* Codex section */}
            <View class="flex-row items-center justify-between px-2 pt-1 pb-1">
              <Text class="text-[11px] font-semibold text-ink-3">Codex</Text>
              <If when={!codexAvailable()}>
                <Text class="text-[10.5px] text-ink-3">未安装</Text>
              </If>
            </View>
            <If when={codexAvailable() && codexModelsResult()?.kind === "ok"}>
              <Each of={codexModelsResult()?.kind === "ok" ? (codexModelsResult() as { kind: "ok"; models: ModelInfo[] }).models.slice(0, 4) : []} key={(m) => m.id}>
                {(m) => (
                  <Button
                    testID={`menu-model:codex:${m().id}`}
                    class="h-[30px] px-2 rounded-[6px] flex-row items-center gap-2 hover:bg-hover-2"
                    onPress={() => pickModel("codex", m().id)}
                  >
                    <Text class="flex-1 text-[12.5px] text-ink line-clamp-1">{m().displayName ?? m().id}</Text>
                    <If when={activeRtId() === "codex" && activeModelId() === m().id}>
                      <Icon name="check" size={13} color="ink" />
                    </If>
                  </Button>
                )}
              </Each>
            </If>
            <If when={!codexAvailable() || codexModelsResult()?.kind !== "ok"}>
              <Each of={REFERENCE_CODEX_MODELS}>
                {(label) => (
                  <Button disabled class="h-[30px] px-2 rounded-[6px] flex-row items-center gap-2 disabled:opacity-45">
                    <Text class="flex-1 text-[12.5px] text-ink">{label()}</Text>
                  </Button>
                )}
              </Each>
            </If>

            {/* Show active non-claude/codex runtime if selected (e.g., scripted or pi) */}
            <If when={Boolean(activeRtId()) && activeRtId() !== "claude" && activeRtId() !== "codex"}>
              <View class="h-px bg-line my-1 mx-0.5" />
              <Button
                class="h-[30px] px-2 rounded-[6px] flex-row items-center gap-2 hover:bg-hover-2"
                onPress={() => pickModel(activeRtId(), null)}
              >
                <RuntimeBadge runtimeId={activeRtId()} />
                <Text class="flex-1 text-[12.5px] text-ink">{`${runtimeDisplayName(activeRtId(), runtimeList())} · 默认`}</Text>
                <Icon name="check" size={13} color="ink" />
              </Button>
            </If>

            <View class="h-px bg-line my-1 mx-0.5" />

            {/* More agents entry */}
            <Button
              testID="more-agents-toggle"
              class="h-[30px] px-2 rounded-[6px] flex-row items-center gap-2 hover:bg-hover-2"
              onPress={() => showMore.set(true)}
            >
              <Text class="flex-1 text-[12.5px] text-ink">更多 agent</Text>
              <Text class="text-[11.5px] text-ink-3">OpenCode, Kimi</Text>
              <Icon name="chev-right" size={12} color="ink-3" />
            </Button>
          </View>
        </If>

        <If when={showMore()}>
          <View class="gap-0.5" testID="more-agents-list">
            <Button
              testID="more-agents-back"
              class="h-[28px] px-2 rounded-[6px] flex-row items-center gap-1.5 hover:bg-hover-2"
              onPress={() => showMore.set(false)}
            >
              <Icon name="chev-right" size={12} color="ink-2" rotateDeg={180} />
              <Text class="text-[12px] font-medium text-ink-2">返回</Text>
            </Button>
            <View class="h-px bg-line my-0.5 mx-0.5" />
            <Each of={otherRuntimes()} key={(r) => r.id}>
              {(r) => {
                const avail = () => r().installation.kind === "available";
                return (
                  <Button
                    testID={`agent:${r().id}`}
                    disabled={!avail()}
                    class="h-[30px] px-2 rounded-[6px] flex-row items-center gap-2 hover:bg-hover-2 disabled:opacity-45"
                    onPress={() => pickRuntime(r().id)}
                  >
                    <RuntimeBadge runtimeId={r().id} />
                    <Text class="flex-1 text-[12.5px] text-ink line-clamp-1">{r().brand.name}</Text>
                    <If when={activeRtId() === r().id}>
                      <Icon name="check" size={13} color="ink" />
                    </If>
                    <If when={activeRtId() !== r().id}>
                      <Text class="text-[10.5px] text-ink-3">{availabilityTag(r().installation.kind)}</Text>
                    </If>
                  </Button>
                );
              }}
            </Each>
          </View>
        </If>
      </View>
    </Popover>
  );
}
