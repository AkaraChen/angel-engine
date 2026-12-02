import { effect, mount, Scroll, Text, View, type ScrollRef } from "nsh";
import { Application } from "nsh/desktop";
import { Composer } from "./src/components/Composer";
import { Header } from "./src/components/Header";
import { Message } from "./src/components/Messages";
import { Sidebar } from "./src/components/Sidebar";
import { appStatus, currentSessionId, isSynced, lastError, sessionView, start, stop } from "./src/store";

function Conversation() {
  let scroll: ScrollRef | undefined;
  // Follow the stream: a new message or part scrolls to the end.
  effect(() => {
    const messages = sessionView().messages;
    if (messages.length > 0) setTimeout(() => scroll?.scrollTo({ y: 1e9, animated: false }), 0);
  });
  return (
    <View class="flex-1">
      <Header />
      <Scroll class="flex-1" ref={(r: ScrollRef) => (scroll = r)}>
        <View class="gap-4 px-6 py-4" selectable>
          <If when={!currentSessionId()}>
            <Text class="text-sm text-muted-foreground">Choose an agent and a folder, then send a message to start a session.</Text>
          </If>
          <If when={currentSessionId() && !isSynced()}>
            <Text class="text-sm text-muted-foreground">Loading…</Text>
          </If>
          <Each of={sessionView().messages} key={(m) => m.id}>
            {(message) => <Message message={message()} />}
          </Each>
        </View>
      </Scroll>
      <If when={lastError()}>
        <Text class="px-4 text-xs text-destructive" testID="error">
          {lastError() ?? ""}
        </Text>
      </If>
      <Composer />
    </View>
  );
}

function App() {
  return (
    <View class="flex-1 flex-row bg-background">
      <Sidebar />
      <If when={appStatus().kind === "failed"}>
        <View class="flex-1 items-center justify-center px-8">
          <Text class="text-sm text-destructive" testID="fatal">
            {appStatus().kind === "failed" ? (appStatus() as { message: string }).message : ""}
          </Text>
        </View>
      </If>
      <If when={appStatus().kind !== "failed"}>
        <Conversation />
      </If>
    </View>
  );
}

Application.on("quit", () => stop());
void start();

// The app's root is its main window's content.
mount(App);
