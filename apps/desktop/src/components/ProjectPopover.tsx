/**
 * Project / working-directory selector popover used in the empty state and header.
 * Lists known projects from `project.list` and lets the user enter any absolute path.
 */
import { signal, Text, View } from "nsh";
import { Button, Input, Popover } from "nsh/base";
import { projectNameOf, shortenPath } from "../lib/format";
import {
  isProjectMenuOpen,
  openProject,
  projectList,
  setProjectMenuOpen,
  setWorkingDirectory,
  workingDirectory,
} from "../store";
import { Icon } from "./Icons";

export function ProjectPopover(props: { variant?: "chip" | "ghost"; triggerTestID?: string }) {
  const pathDraft = signal("");

  const syncOpen = (open: boolean) => {
    if (open) pathDraft.set(workingDirectory());
    setProjectMenuOpen(open);
  };

  const applyPath = async (path: string) => {
    const trimmed = path.trim();
    if (!trimmed) return;
    setWorkingDirectory(trimmed);
    const ok = await openProject(trimmed);
    if (ok) setProjectMenuOpen(false);
  };

  const label = () => {
    const current = workingDirectory();
    if (!current) return "选择项目";
    return props.variant === "chip" ? shortenPath(current) : projectNameOf(current);
  };

  const triggerClass = () =>
    props.variant === "chip"
      ? "h-[26px] px-[9px] rounded-[8px] bg-surface border border-line-strong shadow-btn flex-row items-center gap-1.5 hover:bg-hover"
      : "h-[28px] px-2 rounded-[8px] flex-row items-center gap-1.5 hover:bg-hover-2";

  return (
    <Popover
      open={isProjectMenuOpen()}
      onOpenChange={(e) => syncOpen(e.open)}
      placement="bottom"
      align="start"
      offset={6}
      margin={8}
      closeOnEscape
      closeOnPressOutside
      popupClass="w-[290px] rounded-[10px] bg-surface border border-line shadow-overlay p-2 gap-1.5"
      trigger={
        <View testID={props.triggerTestID ?? "project-picker-btn"} class={triggerClass()}>
          <Icon name="folder" size={props.variant === "chip" ? 13 : 15} color="ink-2" />
          <Text
            class={
              props.variant === "chip"
                ? "font-mono text-[11.5px] font-medium text-ink-2 line-clamp-1"
                : "text-[12px] font-medium text-ink-2 line-clamp-1"
            }
          >
            {label()}
          </Text>
          <If when={props.variant !== "chip"}>
            <Icon name="chev" size={12} color="ink-2" />
          </If>
        </View>
      }
    >
      <View class="gap-1.5">
        <If when={projectList().length > 0}>
          <View class="gap-0.5">
            <Text class="px-1.5 py-0.5 text-[11px] font-semibold text-ink-3">最近项目</Text>
            <Each of={projectList()} key={(p) => p.id}>
              {(p) => (
                <Button
                  class="min-h-[30px] px-2 py-1 rounded-[6px] flex-row items-center gap-2 hover:bg-hover-2"
                  onPress={() => {
                    setWorkingDirectory(p().path);
                    setProjectMenuOpen(false);
                  }}
                >
                  <Icon name="folder" size={13} color="ink-2" />
                  <View class="flex-1">
                    <Text class="text-[12.5px] font-medium text-ink line-clamp-1">{p().name}</Text>
                    <Text class="font-mono text-[10.5px] text-ink-3 line-clamp-1">{shortenPath(p().path)}</Text>
                  </View>
                  <If when={workingDirectory() === p().path}>
                    <Icon name="check" size={13} color="ink" />
                  </If>
                </Button>
              )}
            </Each>
          </View>
          <View class="h-px bg-line my-0.5" />
        </If>
        <Text class="px-1 text-[11px] font-semibold text-ink-3">工作目录（绝对路径）</Text>
        <View class="flex-row items-center gap-1.5">
          <Input
            testID="cwd"
            class="flex-1 h-[30px] rounded-[8px] border border-line-strong bg-field px-2.5 font-mono text-[11.5px] text-ink placeholder:text-ink-3"
            placeholder="/absolute/path/to/project"
            value={pathDraft()}
            onChange={(e) => {
              pathDraft.set(e.value);
              setWorkingDirectory(e.value);
            }}
            onSubmit={() => void applyPath(pathDraft())}
          />
          <Button
            testID="cwd-apply"
            class="h-[30px] px-2.5 rounded-[8px] bg-ink items-center justify-center"
            onPress={() => void applyPath(pathDraft())}
          >
            <Text class="text-[12px] font-medium text-surface">确定</Text>
          </Button>
        </View>
      </View>
    </Popover>
  );
}
