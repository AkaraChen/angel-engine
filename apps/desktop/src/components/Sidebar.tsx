/**
 * Left session navigation sidebar grouped by project, matching the reference preview:
 * top actions (`新建会话 ⌘N`, `搜索 ⌘K`), project-grouped session list with running dots,
 * unsent badges (`N 未发送`), and Chinese relative timestamps, plus bottom `设置`.
 */
import { Scroll, Text, View } from "nsh";
import { Button, Tooltip } from "nsh/base";
import { formatRelativeZh, projectNameOf, shortenPath } from "../lib/format";
import {
  appStatus,
  currentSessionId,
  enterNewChat,
  isSessionRunning,
  openSession,
  projectList,
  sessionList,
  setSearchOpen,
  setSettingsOpen,
  unsentCountOf,
  type ProjectRow,
  type SessionRow,
} from "../store";
import { Icon, RuntimeBadge } from "./Icons";

interface ProjectGroup {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly sessions: SessionRow[];
}

function groupSessionsByProject(projects: readonly ProjectRow[], sessions: readonly SessionRow[]): ProjectGroup[] {
  const byProject = new Map<string, SessionRow[]>();
  for (const s of sessions) {
    const bucket = byProject.get(s.projectId) ?? [];
    bucket.push(s);
    byProject.set(s.projectId, bucket);
  }
  const groups: ProjectGroup[] = [];
  const seen = new Set<string>();
  for (const p of projects) {
    const items = byProject.get(p.id);
    if (items && items.length > 0) {
      seen.add(p.id);
      groups.push({ id: p.id, name: p.name || projectNameOf(p.path), path: p.path, sessions: items });
    }
  }
  for (const [projectId, items] of byProject.entries()) {
    if (!seen.has(projectId) && items.length > 0) {
      groups.push({ id: projectId, name: "未分类项目", path: "", sessions: items });
    }
  }
  return groups;
}

export function SidebarContent(props: { class?: string }) {
  const groups = () => groupSessionsByProject(projectList(), sessionList());
  const statusTooltip = () => {
    const s = appStatus();
    if (s.kind === "ready") return "Sidecar 已连接";
    if (s.kind === "connecting") return "Sidecar 连接中…";
    return `连接失败：${s.message}`;
  };

  return (
    <View class={`flex-1 bg-page ${props.class ?? ""}`}>
      {/* Top navigation actions */}
      <View class="px-2.5 pt-3 pb-2 gap-[2px]">
        <Button
          testID="new-session"
          class="h-[30px] px-2 rounded-[8px] flex-row items-center gap-[9px] hover:bg-hover-2 active:bg-hover-2"
          onPress={() => enterNewChat()}
        >
          <Icon name="plus" size={16} color="ink" />
          <Text class="flex-1 text-[13px] font-medium text-ink">新建会话</Text>
          <Text class="text-[10.5px] font-medium text-ink-3">⌘N</Text>
        </Button>
        <Button
          testID="sidebar-search"
          class="h-[30px] px-2 rounded-[8px] flex-row items-center gap-[9px] hover:bg-hover-2 active:bg-hover-2"
          onPress={() => setSearchOpen(true)}
        >
          <Icon name="search" size={16} color="ink-2" />
          <Text class="flex-1 text-[13px] font-medium text-ink-2">搜索</Text>
          <Text class="text-[10.5px] font-medium text-ink-3">⌘K</Text>
        </Button>
      </View>

      {/* Project-grouped session history */}
      <Scroll class="flex-1">
        <View class="px-2.5 pb-3">
          <If when={groups().length === 0}>
            <View class="px-2 py-4">
              <Text class="text-[12px] text-ink-3">暂无会话记录</Text>
            </View>
          </If>
          <Each of={groups()} key={(g) => g.id}>
            {(group) => (
              <View>
                <View class="flex-row items-center gap-1.5 pt-3 pb-1 px-2">
                  <Icon name="folder" size={12} color="ink-3" />
                  <Text class="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3 line-clamp-1">
                    {group().name}
                  </Text>
                  <View class="flex-1" />
                  <If when={group().path.length > 0}>
                    <Text class="font-mono text-[10.5px] text-ink-3 line-clamp-1">{shortenPath(group().path)}</Text>
                  </If>
                </View>
                <View class="gap-[1px]">
                  <Each of={group().sessions} key={(s) => s.id}>
                    {(session) => {
                      const active = () => currentSessionId() === session().id;
                      const running = () => isSessionRunning(session().id);
                      const unsent = () => unsentCountOf(session().id);
                      return (
                        <Button
                          testID="session-row"
                          selected={active()}
                          class={
                            active()
                              ? "h-[30px] px-2 rounded-[8px] bg-surface border border-line-strong shadow-btn flex-row items-center gap-2"
                              : "h-[30px] px-2 rounded-[8px] flex-row items-center gap-2 hover:bg-hover-2"
                          }
                          onPress={() => void openSession(session().id)}
                        >
                          <RuntimeBadge runtimeId={session().runtime} />
                          <Text
                            class={
                              active()
                                ? "flex-1 text-[13px] font-medium text-ink line-clamp-1"
                                : "flex-1 text-[13px] text-ink-2 line-clamp-1"
                            }
                          >
                            {session().title ?? "新会话"}
                          </Text>
                          <If when={running()}>
                            <View class="w-[7px] h-[7px] rounded-full bg-accent animate-pulse" />
                          </If>
                          <If when={!running() && unsent() > 0}>
                            <View class="h-[18px] px-1.5 rounded-[5px] bg-orange-tint items-center justify-center">
                              <Text class="text-[10.5px] font-semibold text-orange">{`${unsent()} 未发送`}</Text>
                            </View>
                          </If>
                          <If when={!running() && unsent() === 0}>
                            <Text class="text-[11px] text-ink-3">{formatRelativeZh(session().updatedAt)}</Text>
                          </If>
                        </Button>
                      );
                    }}
                  </Each>
                </View>
              </View>
            )}
          </Each>
        </View>
      </Scroll>

      {/* Bottom footer */}
      <View class="border-t border-line p-2.5 flex-row items-center gap-1.5">
        <Button
          testID="settings-btn"
          class="flex-1 h-[30px] px-2 rounded-[8px] flex-row items-center gap-[9px] hover:bg-hover-2"
          onPress={() => setSettingsOpen(true)}
        >
          <Icon name="gear" size={16} color="ink-2" />
          <Text class="flex-1 text-[13px] font-medium text-ink-2">设置</Text>
        </Button>
        <View
          testID={appStatus().kind === "ready" ? "connected-dot" : "status-dot"}
          class={
            appStatus().kind === "ready"
              ? "w-2 h-2 rounded-full bg-green mr-1"
              : appStatus().kind === "failed"
                ? "w-2 h-2 rounded-full bg-red mr-1"
                : "w-2 h-2 rounded-full bg-orange mr-1"
          }
          tooltip={
            <Tooltip class="rounded-[6px] bg-tooltip-bg px-2 py-1 shadow-overlay">
              <Text class="text-[11.5px] text-tooltip-fg">{statusTooltip()}</Text>
            </Tooltip>
          }
        />
      </View>
    </View>
  );
}

export function Sidebar() {
  return (
    <View class="w-[252px] shrink-0 border-r border-line">
      <SidebarContent />
    </View>
  );
}
