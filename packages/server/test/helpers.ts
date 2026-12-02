import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eventsOf } from "@botiverse/oar/browser";
import { AppServices } from "../src/app-services.ts";
import { createRegistry } from "../src/runtimes.ts";
import type { SessionStreamItem } from "../src/services.ts";

export function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), `angel-${prefix}-`));
}

export function scriptedServices(dataDir: string): AppServices {
  return new AppServices({ dataDir, registry: createRegistry({ scripted: true }) });
}

/** Collects a `session.events` stream in the background until `stop()`. */
export function collect(services: AppServices, sessionId: string) {
  const controller = new AbortController();
  const items: SessionStreamItem[] = [];
  const done = (async () => {
    for await (const item of services.sessions.events(sessionId, controller.signal)) items.push(item);
  })();
  return {
    items,
    async stop() {
      controller.abort();
      await done;
    },
    /** Waits until `predicate(items)` holds (polling), or throws after `ms`. */
    async until(predicate: (items: SessionStreamItem[]) => boolean, ms = 10_000) {
      const deadline = Date.now() + ms;
      while (!predicate(items)) {
        if (Date.now() > deadline) throw new Error("timed out waiting for session events");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    },
  };
}

/** How many root turns ended among `items`. */
export function turnsEnded(items: readonly SessionStreamItem[]): number {
  return items.filter(
    (item) =>
      item.kind === "record" &&
      item.record.kind === "frame" &&
      item.record.agentPath.length === 0 &&
      eventsOf(item.record).some((event) => event.kind === "turn_ended"),
  ).length;
}

export const records = (items: readonly SessionStreamItem[]) =>
  items.flatMap((item) => (item.kind === "record" ? [item] : []));
