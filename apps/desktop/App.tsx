import { effect, keymap, mount, Scroll, Text, View, windowSize, type ScrollRef } from "nsh";
import { Sheet } from "nsh/base";
import { Application } from "nsh/desktop";
import type { ViewMessage, ViewTurn } from "@botiverse/oar/browser";
import { Composer } from "./src/components/Composer";
import { SearchDialog, SettingsDialog } from "./src/components/Dialogs";
import { EmptyState } from "./src/components/EmptyState";
import { Header } from "./src/components/Header";
import { Message } from "./src/components/Messages";
import { Sidebar, SidebarContent } from "./src/components/Sidebar";
import {
  abort,
  appStatus,
  currentSessionId,
  enterNewChat,
  isModelMenuOpen,
  isProjectMenuOpen,
  isRunning,
  isSearchOpen,
  isSettingsOpen,
  isSidebarOpen,
  isSynced,
  lastError,
  sessionView,
  setActiveModelMenu,
  setProjectMenuOpen,
  setSearchOpen,
  setSettingsOpen,
  setSidebarOpen,
  start,
  stop,
  toggleComposerMode,
} from "./src/store";

function latestTurnId(messages: readonly ViewMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.kind === "turn") return m.id;
  }
  return null;
}

function latestCompletedTurnId(messages: readonly ViewMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.kind === "turn" && (m as ViewTurn).outcome !== undefined) return m.id;
  }
  return null;
}

function Conversation() {
  let scroll: ScrollRef | undefined;
  // Follow the stream: a new message or part scrolls to the end.
  effect(() => {
    const messages = sessionView().messages;
    if (messages.length > 0) setTimeout(() => scroll?.scrollTo({ y: 1e9, animated: false }), 0);
  });

  const lastTurn = () => latestTurnId(sessionView().messages);
  const lastCompleted = () => latestCompletedTurnId(sessionView().messages);

  return (
    <View class="flex-1 bg-surface min-w-0">
      <Header />
      <If when={!currentSessionId()}>
        <EmptyState />
      </If>
      <If when={Boolean(currentSessionId())}>
        <Scroll class="flex-1" testID="conversation" ref={(r: ScrollRef) => (scroll = r)}>
          <View class="w-full max-w-[720px] self-center gap-[18px] px-4 py-7" selectable>
            <If when={!isSynced()}>
              <Text class="text-[13px] text-ink-3">加载中…</Text>
            </If>
            <Each of={sessionView().messages} key={(m) => m.id}>
              {(message) => (
                <Message
                  message={message()}
                  isLatestTurn={message().id === lastTurn()}
                  showContext={message().id === lastCompleted()}
                />
              )}
            </Each>
          </View>
        </Scroll>
        <If when={lastError()}>
          <View class="w-full max-w-[720px] self-center px-4 pb-1">
            <Text class="text-[12px] text-red" testID="error">
              {lastError() ?? ""}
            </Text>
          </View>
        </If>
        <Composer />
      </If>
    </View>
  );
}

function App() {
  const isCompact = () => windowSize().width < 768;

  keymap.bind(
    "alt+enter",
    () => {
      toggleComposerMode();
    },
    { when: "always", overFocused: true },
  );

  keymap.bind(
    "mod+n",
    () => {
      enterNewChat();
    },
    { when: "always" },
  );

  keymap.bind(
    "mod+k",
    () => {
      setSearchOpen(!isSearchOpen());
    },
    { when: "always" },
  );

  keymap.bind(
    "escape",
    () => {
      if (isSearchOpen()) return setSearchOpen(false);
      if (isSettingsOpen()) return setSettingsOpen(false);
      if (isModelMenuOpen()) return setActiveModelMenu(null);
      if (isProjectMenuOpen()) return setProjectMenuOpen(false);
      if (isSidebarOpen()) return setSidebarOpen(false);
      if (isRunning()) void abort();
    },
    { when: "always", passThrough: true },
  );

  return (
    <View class="flex-1 flex-row bg-surface">
      <If when={!isCompact()}>
        <Sidebar />
      </If>
      <If when={isCompact()}>
        <Sheet
          side="left"
          open={isSidebarOpen()}
          onOpenChange={(e) => setSidebarOpen(e.open)}
          closeOnEscape
          closeOnBackdropPress
          backdropClass="bg-black/25"
          popupClass="w-[260px] h-full bg-page border-r border-line"
        >
          <SidebarContent />
        </Sheet>
      </If>
      <If when={appStatus().kind === "failed"}>
        <View class="flex-1 items-center justify-center px-8 bg-surface">
          <Text class="text-[13.5px] text-red" testID="fatal">
            {appStatus().kind === "failed" ? (appStatus() as { message: string }).message : ""}
          </Text>
        </View>
      </If>
      <If when={appStatus().kind !== "failed"}>
        <Conversation />
      </If>
      <SearchDialog />
      <SettingsDialog />
    </View>
  );
}

Application.on("quit", () => stop());
void start();

// The app's root is its main window's content.
mount(App);
