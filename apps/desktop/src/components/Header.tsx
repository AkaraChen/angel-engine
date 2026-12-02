/**
 * Top bar: mobile drawer trigger, session title + live status pill, working directory chip,
 * agent+model selector, context window ring, quick actions (`新建会话 ⌘N`, `搜索 ⌘K`), and theme toggle.
 */
import { Canvas, Text, token, View, windowSize } from "nsh";
import { Button, Tooltip } from "nsh/base";
import { formatTokens, phaseLabelZh } from "../lib/format";
import {
  currentSession,
  currentSessionId,
  enterNewChat,
  isDark,
  isRunning,
  sessionView,
  setSearchOpen,
  setSidebarOpen,
  toggleColorScheme,
  viewRuntime,
} from "../store";
import { Icon, LoaderDots, RuntimeBadge } from "./Icons";
import { ModelPopover } from "./ModelPopover";
import { ProjectPopover } from "./ProjectPopover";

function ContextRing() {
  const ctx = () => sessionView().context;
  const fraction = () => {
    const c = ctx();
    if (!c || c.tokens === null) return 0;
    if (c.percent !== null) return Math.min(1, Math.max(0.02, c.percent / 100));
    if (c.contextWindow && c.contextWindow > 0) return Math.min(1, Math.max(0.02, c.tokens / c.contextWindow));
    return 0;
  };
  const label = () => {
    const c = ctx();
    if (!c || c.tokens === null) return "上下文用量";
    const used = formatTokens(c.tokens);
    const total = c.contextWindow ? formatTokens(c.contextWindow) : "—";
    return `上下文 ${used} / ${total}`;
  };

  return (
    <If when={ctx() !== null && ctx()?.tokens !== null}>
      <View
        testID="context-ring"
        class="w-[22px] h-[22px] items-center justify-center"
        tooltip={
          <Tooltip class="rounded-[6px] bg-tooltip-bg px-2 py-1 shadow-overlay">
            <Text class="text-[11.5px] text-tooltip-fg">{label()}</Text>
          </Tooltip>
        }
      >
        <Canvas
          style={{ width: 22, height: 22 }}
          draw={(cx) => {
            const track = token("line-strong") as string;
            const bar = token("ink-2") as string;
            const r = 8;
            const mid = 11;
            cx.clearRect(0, 0, 22, 22);
            cx.beginPath();
            cx.arc(mid, mid, r, 0, Math.PI * 2);
            cx.strokeStyle = track;
            cx.lineWidth = 2.5;
            cx.stroke();

            const f = fraction();
            if (f > 0) {
              cx.beginPath();
              cx.arc(mid, mid, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f);
              cx.strokeStyle = bar;
              cx.lineWidth = 2.5;
              cx.lineCap = "round";
              cx.stroke();
            }
          }}
        />
      </View>
    </If>
  );
}

export function Header() {
  const isCompact = () => windowSize().width < 768;
  const hasSession = () => Boolean(currentSessionId());
  const runLabel = () => {
    const s = sessionView().status;
    return s.kind === "running" ? phaseLabelZh(s.phase) : "运行中";
  };

  return (
    <View
      class={
        hasSession()
          ? "h-[52px] shrink-0 flex-row items-center gap-2.5 px-[18px] border-b border-line bg-surface"
          : "h-[52px] shrink-0 flex-row items-center gap-2.5 px-[18px] bg-surface"
      }
    >
      <If when={isCompact()}>
        <Button
          testID="sidebar-toggle"
          class="w-7 h-7 rounded-[8px] items-center justify-center hover:bg-hover-2"
          onPress={() => setSidebarOpen(true)}
        >
          <Icon name="menu" size={16} color="ink-2" />
        </Button>
      </If>

      <If when={hasSession()}>
        <RuntimeBadge runtimeId={viewRuntime()} />
        <Text class="text-[13.5px] font-semibold text-ink line-clamp-1 max-w-[240px]" testID="header-title">
          {currentSession()?.title ?? "新会话"}
        </Text>
        <If when={isRunning()}>
          <View
            testID="session-status"
            class="h-[18px] px-1.5 rounded-[5px] bg-accent-tint flex-row items-center gap-1"
          >
            <LoaderDots size="sm" />
            <Text class="text-[10.5px] font-semibold text-accent-ink">{runLabel()}</Text>
          </View>
        </If>
      </If>

      <View class="flex-1" />

      {/* Desktop session metadata chips */}
      <If when={!isCompact() && hasSession()}>
        <ProjectPopover variant="chip" triggerTestID="header-cwd-btn" />
        <ModelPopover
          anchorId="header"
          triggerTestID="header-model-btn"
          variant="chip"
          placement="bottom"
          align="end"
        />
        <ContextRing />
      </If>

      {/* Quick actions: 新建会话 ⌘N / 搜索 ⌘K / 浅色深色切换 */}
      <If when={!isCompact()}>
        <Button
          testID="header-new-session"
          class="h-[26px] px-2 rounded-[8px] flex-row items-center gap-1.5 hover:bg-hover-2"
          onPress={() => enterNewChat()}
        >
          <Icon name="plus" size={13} color="ink-2" />
          <Text class="text-[12px] font-medium text-ink-2">新建会话</Text>
          <Text class="text-[10.5px] text-ink-3">⌘N</Text>
        </Button>
        <Button
          testID="header-search"
          class="h-[26px] px-2 rounded-[8px] flex-row items-center gap-1.5 hover:bg-hover-2"
          onPress={() => setSearchOpen(true)}
        >
          <Icon name="search" size={13} color="ink-2" />
          <Text class="text-[12px] font-medium text-ink-2">搜索</Text>
          <Text class="text-[10.5px] text-ink-3">⌘K</Text>
        </Button>
      </If>

      <If when={isCompact()}>
        <Button
          testID="header-new-session"
          class="w-7 h-7 rounded-[8px] items-center justify-center hover:bg-hover-2"
          onPress={() => enterNewChat()}
        >
          <Icon name="plus" size={15} color="ink-2" />
        </Button>
        <Button
          testID="header-search"
          class="w-7 h-7 rounded-[8px] items-center justify-center hover:bg-hover-2"
          onPress={() => setSearchOpen(true)}
        >
          <Icon name="search" size={15} color="ink-2" />
        </Button>
      </If>

      <Button
        testID="theme-toggle"
        class="w-7 h-7 rounded-[8px] items-center justify-center hover:bg-hover-2"
        onPress={() => toggleColorScheme()}
        tooltip={
          <Tooltip class="rounded-[6px] bg-tooltip-bg px-2 py-1 shadow-overlay">
            <Text class="text-[11.5px] text-tooltip-fg">{isDark() ? "切换到浅色模式" : "切换到深色模式"}</Text>
          </Tooltip>
        }
      >
        <Icon name={isDark() ? "sun" : "moon"} size={15} color="ink-2" />
      </Button>
    </View>
  );
}
