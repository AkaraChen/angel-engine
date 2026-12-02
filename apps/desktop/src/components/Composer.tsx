/**
 * The composer: text, images (dropped or pasted files, by path), and the
 * actions the session offers. Steer and the image entry exist only where the
 * capabilities say so; while a turn runs, Send queues.
 */
import { signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import {
  abort,
  addImages,
  composerImages,
  composerText,
  controls,
  isPending,
  isRunning,
  queue,
  removeImage,
  restoreToComposer,
  setComposerText,
  submit,
  withdraw,
} from "../store";

function Action(props: { label: string; testID: string; onPress: () => void; disabled?: boolean; tone?: "primary" | "plain" | "danger" }) {
  const tone = () =>
    props.tone === "primary"
      ? "bg-primary text-primary-foreground"
      : props.tone === "danger"
        ? "bg-destructive text-primary-foreground"
        : "bg-secondary text-secondary-foreground";
  return (
    <Button
      testID={props.testID}
      class={`rounded-md px-3 py-1.5 disabled:opacity-40 ${tone().split(" ")[0]}`}
      disabled={props.disabled ?? false}
      onPress={props.onPress}
    >
      <Text class={`text-sm ${tone().split(" ")[1]}`}>{props.label}</Text>
    </Button>
  );
}

function QueueList() {
  return (
    <If when={queue().length > 0}>
      <View class="gap-1 rounded-md border border-border px-2 py-1" testID="queue">
        <Text class="text-xs font-semibold text-muted-foreground">Queued</Text>
        <Each of={queue()} key={(entry) => entry.key}>
          {(entry) => (
            <View class="flex-row items-center gap-2">
              <Text class="flex-1 text-sm text-foreground line-clamp-1">
                {entry().text}
              </Text>
              <Text class="text-xs text-muted-foreground">
                {entry().unsent ? `not sent${entry().reason ? ` (${entry().reason})` : ""}` : entry().held ? "held" : entry().state}
              </Text>
              <If when={entry().held && controls().withdraw && entry().inputId}>
                <Action label="Withdraw" testID="withdraw" onPress={() => void withdraw(entry().inputId ?? "")} />
              </If>
              <If when={entry().unsent}>
                <Action label="Edit & resend" testID="resend" onPress={() => restoreToComposer(entry())} />
              </If>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}

export function Composer() {
  const imagePath = signal("");
  const dragging = signal(false);
  const send = () => void submit(isRunning() ? "queue" : "prompt");
  return (
    <View
      class={dragging() ? "gap-2 border-t-2 border-primary px-4 py-3" : "gap-2 border-t border-border px-4 py-3"}
      onFileDragEnter={() => dragging.set(true)}
      onFileDragLeave={() => dragging.set(false)}
      onFileDrop={(e) => {
        dragging.set(false);
        if (controls().images) addImages(e.uris);
      }}
    >
      <QueueList />
      <If when={composerImages().length > 0}>
        <View class="flex-row flex-wrap gap-1">
          <Each of={composerImages()}>
            {(path) => (
              <Button class="flex-row items-center gap-1 rounded-md bg-muted px-2 py-0.5" onPress={() => removeImage(path())}>
                <Text class="text-xs text-foreground">{path().split("/").pop() ?? path()}</Text>
                <Text class="text-xs text-muted-foreground">×</Text>
              </Button>
            )}
          </Each>
        </View>
      </If>
      <Input
        testID="composer"
        class="min-h-[64px] rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
        multiline
        submitBehavior="submit"
        placeholder={isRunning() ? "Steer or queue a message…" : "Message the agent…"}
        value={composerText()}
        onChange={(e) => setComposerText(e.value)}
        onSubmit={send}
        onPaste={(e) => {
          if (controls().images && e.uris.length > 0) addImages(e.uris);
        }}
      />
      <View class="flex-row items-center gap-2">
        <If when={controls().images}>
          <Input
            testID="image-path"
            class="flex-1 rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
            placeholder="Drop images here, or type an image's absolute path and press Enter"
            value={imagePath()}
            onChange={(e) => imagePath.set(e.value)}
            onSubmit={() => {
              addImages([imagePath().trim()]);
              imagePath.set("");
            }}
          />
        </If>
        <If when={!controls().images}>
          <View class="flex-1" />
        </If>
        <If when={isRunning()}>
          <If when={controls().steer}>
            <Action label="Steer" testID="steer" disabled={isPending()} onPress={() => void submit("steer")} />
          </If>
          <Action label="Queue" testID="queue-button" disabled={isPending()} onPress={() => void submit("queue")} />
          <Action label="Stop" testID="abort" tone="danger" onPress={() => void abort()} />
        </If>
        <If when={!isRunning()}>
          <Action label="Send" testID="send" tone="primary" disabled={isPending()} onPress={send} />
        </If>
      </View>
    </View>
  );
}
