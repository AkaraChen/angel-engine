/** The session list, the folder new sessions run in, and New session. */
import { Scroll, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import {
  appStatus,
  currentSessionId,
  isPending,
  newSession,
  openSession,
  sessionList,
  setWorkingDirectory,
  workingDirectory,
} from "../store";

function relative(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export function Sidebar() {
  return (
    <View class="w-72 gap-3 border-r border-sidebar-border bg-sidebar px-3 py-3">
      <View class="flex-row items-center gap-2">
        <Text class="flex-1 text-base font-semibold text-sidebar-foreground">angel-engine</Text>
        <Text class="text-xs text-muted-foreground" testID="status">
          {appStatus().kind === "ready" ? "connected" : appStatus().kind}
        </Text>
      </View>
      <View class="gap-1">
        <Text class="text-xs text-muted-foreground">Folder</Text>
        <Input
          testID="cwd"
          class="rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
          placeholder="/absolute/path/to/project"
          value={workingDirectory()}
          onChange={(e) => setWorkingDirectory(e.value)}
        />
      </View>
      <Button
        testID="new-session"
        class="items-center rounded-md bg-sidebar-primary px-3 py-1.5 disabled:opacity-40"
        disabled={isPending() || appStatus().kind !== "ready"}
        onPress={() => void newSession()}
      >
        <Text class="text-sm text-sidebar-primary-foreground">New session</Text>
      </Button>
      <Scroll class="flex-1">
        <View class="gap-1">
          <Each of={sessionList()} key={(s) => s.id}>
            {(session) => (
              <Button
                testID="session-row"
                class={
                  currentSessionId() === session().id
                    ? "gap-0.5 rounded-md bg-sidebar-accent px-2 py-1.5"
                    : "gap-0.5 rounded-md px-2 py-1.5 hover:bg-sidebar-accent"
                }
                onPress={() => void openSession(session().id)}
              >
                <Text class="text-sm text-sidebar-foreground line-clamp-1">
                  {session().title ?? "New session"}
                </Text>
                <Text class="text-xs text-muted-foreground line-clamp-1">
                  {`${session().runtime}${session().model ? ` · ${session().model}` : ""} · ${relative(session().updatedAt)}`}
                </Text>
              </Button>
            )}
          </Each>
        </View>
      </Scroll>
    </View>
  );
}
