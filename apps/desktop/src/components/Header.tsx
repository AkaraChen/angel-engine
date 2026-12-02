/**
 * Agent and model selection (pills: every available agent, every listed model), from `runtime.list` / `runtime.models`, and what
 * the agent can do (`runtime.capabilities`). Nothing here names a provider:
 * no agent or model is preselected but the user's last choice.
 */
import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { phaseLabel } from "@botiverse/oar/observe";
import {
  controls,
  currentSession,
  modelList,
  runtimeCapabilities,
  runtimeList,
  selectedModel,
  selectedRuntime,
  selectModel,
  selectRuntime,
  sessionView,
} from "../store";

function Chip(props: { label: string; on: boolean }) {
  return (
    <View class={props.on ? "rounded-full bg-accent px-2 py-0.5" : "rounded-full border border-border px-2 py-0.5 opacity-60"}>
      <Text class="text-xs text-accent-foreground">{`${props.on ? "✓" : "✗"} ${props.label}`}</Text>
    </View>
  );
}

function Pill(props: { label: string; selected: boolean; disabled?: boolean; testID: string; onPress: () => void }) {
  return (
    <Button
      testID={props.testID}
      selected={props.selected}
      disabled={props.disabled ?? false}
      class={props.selected ? "rounded-md bg-primary px-2 py-1" : "rounded-md border border-border px-2 py-1 hover:bg-accent disabled:opacity-40"}
      onPress={props.onPress}
    >
      <Text class={props.selected ? "text-xs text-primary-foreground" : "text-xs text-foreground"}>{props.label}</Text>
    </Button>
  );
}

export function Header() {
  const available = () => runtimeList().filter((r) => r.installation.kind === "available");
  const unavailable = () => runtimeList().filter((r) => r.installation.kind !== "available");
  const models = () => {
    const list = modelList();
    return list?.kind === "ok" ? list.models : [];
  };
  const status = () => {
    const s = sessionView().status;
    return s.kind === "running" ? phaseLabel(s.phase) : "idle";
  };
  return (
    <View class="gap-2 border-b border-border px-4 py-2">
      <View class="flex-row flex-wrap items-center gap-1" testID="agent">
        <Text class="w-14 text-xs text-muted-foreground">Agent</Text>
        <Each of={available()} key={(r) => r.id}>
          {(r) => (
            <Pill
              testID={`agent:${r().id}`}
              label={r().brand.name}
              selected={selectedRuntime() === r().id}
              onPress={() => void selectRuntime(r().id)}
            />
          )}
        </Each>
        <If when={unavailable().length > 0}>
          <Text class="text-xs text-muted-foreground">{`+${unavailable().length} not installed`}</Text>
        </If>
        <View class="flex-1" />
        <Text class="text-xs text-muted-foreground" testID="session-status">
          {currentSession() ? `${currentSession()?.runtime} · ${status()}` : ""}
        </Text>
      </View>
      <View class="flex-row flex-wrap items-center gap-1" testID="model">
        <Text class="w-14 text-xs text-muted-foreground">Model</Text>
        <Pill testID="model:default" label="Agent default" selected={selectedModel() === null} onPress={() => void selectModel(null)} />
        <Each of={models()} key={(m) => m.id}>
          {(m) => (
            <Pill
              testID={`model:${m().id}`}
              label={m().displayName ?? m().id}
              selected={selectedModel() === m().id}
              disabled={m().disabled !== undefined}
              onPress={() => void selectModel(m().id)}
            />
          )}
        </Each>
        <If when={modelList() && modelList()?.kind !== "ok"}>
          <Text class="text-xs text-muted-foreground line-clamp-1">
            {(() => {
              const list = modelList();
              return list?.kind === "unsupported" ? list.reason : list?.kind === "unauthenticated" ? "sign in to list models" : "";
            })()}
          </Text>
        </If>
      </View>
      <View class="flex-row flex-wrap gap-1">
        <Chip label="steer" on={controls().steer} />
        <Chip label="images" on={controls().images} />
        <Chip label="withdraw" on={controls().withdraw} />
        <If when={runtimeCapabilities()?.manualCompaction !== undefined}>
          <Chip label="compaction" on={runtimeCapabilities()?.manualCompaction?.kind === "supported"} />
        </If>
        <If when={controls().durableQueue !== null}>
          <Chip label="durable queue" on={controls().durableQueue === true} />
        </If>
      </View>
    </View>
  );
}
