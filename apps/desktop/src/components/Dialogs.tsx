/**
 * Search dialog (`⌘K`) and Settings dialog (`设置`), built on `nsh/base`'s `Dialog`.
 */
import { Scroll, Text, View } from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import { formatRelativeZh, projectNameOf, shortenPath } from "../lib/format";
import {
  appStatus,
  controls,
  currentSearchQuery,
  isSearching,
  isDark,
  isSearchOpen,
  isSettingsOpen,
  openSession,
  projectList,
  runtimeCapabilities,
  searchResults,
  setSearchOpen,
  setSearchQuery,
  setSettingsOpen,
  toggleColorScheme,
} from "../store";
import { Icon, RuntimeBadge } from "./Icons";

export function SearchDialog() {
  // `session.search`: the sidecar matches titles, projects, runtimes and every input sent.
  const filtered = () => searchResults();

  return (
    <Dialog
      open={isSearchOpen()}
      onOpenChange={(e) => setSearchOpen(e.open)}
      closeOnEscape
      closeOnBackdropPress
      accessibilityLabel="搜索会话"
      backdropClass="bg-black/25"
      class="w-[480px] max-w-[92%] rounded-[14px] bg-surface border border-line shadow-overlay p-3 gap-2.5"
      testID="search-dialog"
    >
      <View class="flex-row items-center gap-2 border-b border-line pb-2">
        <Icon name="search" size={15} color="ink-2" />
        <Input
          testID="search-input"
          class="flex-1 text-[13px] text-ink placeholder:text-ink-3"
          placeholder="搜索会话标题、项目名或路径…"
          value={currentSearchQuery()}
          onChange={(e) => setSearchQuery(e.value)}
        />
        <Button class="w-6 h-6 rounded-[6px] items-center justify-center hover:bg-hover-2" onPress={() => setSearchOpen(false)}>
          <Icon name="x" size={13} color="ink-3" />
        </Button>
      </View>

      <Scroll class="max-h-[300px]">
        <View class="gap-0.5">
          <If when={filtered().length === 0}>
            <View class="py-6 items-center">
              <Text class="text-[12.5px] text-ink-3">{isSearching() ? "搜索中…" : "没有匹配的会话"}</Text>
            </View>
          </If>
          <Each of={filtered()} key={(hit) => hit.session.id}>
            {(hit) => {
              const s = () => hit().session;
              const proj = () => projectList().find((p) => p.id === s().projectId);
              return (
                <Button
                  testID="search-hit"
                  class="min-h-[36px] px-2.5 py-1.5 rounded-[8px] flex-row items-center gap-2.5 hover:bg-hover-2"
                  onPress={() => {
                    setSearchOpen(false);
                    void openSession(s().id);
                  }}
                >
                  <RuntimeBadge runtimeId={s().runtime} />
                  <View class="flex-1">
                    <Text class="text-[13px] text-ink line-clamp-1">{s().title ?? "新会话"}</Text>
                    <If when={hit().snippet !== null}>
                      <Text class="text-[11.5px] text-ink-2 line-clamp-1" testID="search-snippet">
                        {hit().snippet ?? ""}
                      </Text>
                    </If>
                    <If when={proj() !== undefined}>
                      <Text class="font-mono text-[10.5px] text-ink-3 line-clamp-1">
                        {`${proj()?.name ?? projectNameOf(proj()?.path ?? "")} · ${shortenPath(proj()?.path ?? "")}`}
                      </Text>
                    </If>
                  </View>
                  <Text class="text-[11px] text-ink-3">{formatRelativeZh(s().updatedAt)}</Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </Scroll>
    </Dialog>
  );
}

function CapPill(props: { label: string; enabled: boolean }) {
  return (
    <View
      class={
        props.enabled
          ? "h-[22px] px-2 rounded-[6px] bg-green-tint items-center justify-center"
          : "h-[22px] px-2 rounded-[6px] bg-hover-2 items-center justify-center"
      }
    >
      <Text class={props.enabled ? "text-[11px] font-medium text-green" : "text-[11px] text-ink-3"}>
        {`${props.enabled ? "✓" : "–"} ${props.label}`}
      </Text>
    </View>
  );
}

export function SettingsDialog() {
  const st = () => appStatus();
  return (
    <Dialog
      open={isSettingsOpen()}
      onOpenChange={(e) => setSettingsOpen(e.open)}
      closeOnEscape
      closeOnBackdropPress
      accessibilityLabel="设置"
      backdropClass="bg-black/25"
      class="w-[420px] max-w-[92%] rounded-[14px] bg-surface border border-line shadow-overlay p-4 gap-4"
      testID="settings-dialog"
    >
      <View class="flex-row items-center justify-between">
        <Text class="text-[14px] font-semibold text-ink">设置</Text>
        <Button class="w-6 h-6 rounded-[6px] items-center justify-center hover:bg-hover-2" onPress={() => setSettingsOpen(false)}>
          <Icon name="x" size={14} color="ink-2" />
        </Button>
      </View>

      <View class="gap-1.5">
        <Text class="text-[11.5px] font-semibold text-ink-3">外观主题</Text>
        <View class="flex-row p-[2px] bg-hover-2 rounded-[8px] gap-[2px] self-start">
          <Button
            class={!isDark() ? "px-3 py-1 rounded-[6px] bg-surface shadow-btn" : "px-3 py-1 rounded-[6px]"}
            onPress={() => {
              if (isDark()) toggleColorScheme();
            }}
          >
            <Text class={!isDark() ? "text-[12px] font-medium text-ink" : "text-[12px] font-medium text-ink-2"}>浅色</Text>
          </Button>
          <Button
            class={isDark() ? "px-3 py-1 rounded-[6px] bg-surface shadow-btn" : "px-3 py-1 rounded-[6px]"}
            onPress={() => {
              if (!isDark()) toggleColorScheme();
            }}
          >
            <Text class={isDark() ? "text-[12px] font-medium text-ink" : "text-[12px] font-medium text-ink-2"}>深色</Text>
          </Button>
        </View>
      </View>

      <View class="gap-1.5">
        <Text class="text-[11.5px] font-semibold text-ink-3">当前 Agent 能力</Text>
        <View class="flex-row flex-wrap gap-1.5">
          <CapPill label="Steer" enabled={controls().steer} />
          <CapPill label="图片" enabled={controls().images} />
          <CapPill label="撤回" enabled={controls().withdraw} />
          <CapPill label="上下文压缩" enabled={runtimeCapabilities()?.manualCompaction?.kind === "supported"} />
          <CapPill label="持久队列" enabled={controls().durableQueue === true} />
        </View>
      </View>

      <View class="gap-1 border-t border-line pt-3">
        <Text class="text-[11.5px] font-semibold text-ink-3">Sidecar 状态</Text>
        <Text class="text-[12px] text-ink-2">
          {st().kind === "ready" ? "已连接" : st().kind === "connecting" ? "连接中…" : `错误：${(st() as { message: string }).message}`}
        </Text>
        <If when={st().kind === "ready"}>
          <Text class="font-mono text-[11px] text-ink-3 line-clamp-2">
            {`数据目录：${(st() as { dataDir: string }).dataDir}`}
          </Text>
        </If>
      </View>
    </Dialog>
  );
}
