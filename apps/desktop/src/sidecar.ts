/**
 * The app's link to the sidecar: `angel-native`'s `Sidecar` (Rust) spawns it
 * and bridges its stdin/stdout; this wraps those lines as a `LineTransport`
 * and builds the tRPC client on the stdio link. The UI never touches the
 * disk: everything goes through these procedures.
 */
import { createTRPCClient } from "@trpc/client";
import type { AppRouter } from "@angel-engine/server";
import { Sidecar } from "angel-native";
import { PROTOCOL_HASH } from "./protocol.gen";
import { stdioLink, type LineTransport } from "./trpc/stdio-link";

export type Client = ReturnType<typeof createTRPCClient<AppRouter>>;

export interface Connection {
  readonly client: Client;
  readonly sidecar: Sidecar;
  /** The data directory the sidecar reported in the handshake. */
  readonly dataDir: string;
  /** Resolves when the sidecar closed its stdout (it exited). */
  readonly closed: Promise<string>;
}

/** Starts the sidecar (`args` after `--data-dir`) and checks the protocol hash both sides were built with. */
export async function connect(args: string[] = []): Promise<Connection> {
  const sidecar = new Sidecar();
  sidecar.start(args);
  const listeners = new Set<(line: string) => void>();
  const closed = (async () => {
    while (true) {
      let lines: string[];
      try {
        lines = await sidecar.read();
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
      for (const line of lines) for (const listener of listeners) listener(line);
    }
  })();
  const transport: LineTransport = {
    send: (line) => sidecar.send(line),
    onLine: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const client = createTRPCClient<AppRouter>({ links: [stdioLink<AppRouter>(transport)] });
  const handshake = await client.system.handshake.query({ protocol: PROTOCOL_HASH });
  if (!handshake.ok) {
    sidecar.stop();
    throw new Error(`protocol mismatch: app ${PROTOCOL_HASH}, sidecar ${handshake.protocol} (${sidecar.binary}); rebuild packages/server`);
  }
  return { client, sidecar, closed, dataDir: handshake.dataDir };
}
