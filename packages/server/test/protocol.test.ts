import { expect, test } from "bun:test";
import { PROTOCOL_HASH as APP } from "../../../apps/desktop/src/protocol.gen.ts";
import { computeProtocolHash } from "../scripts/protocol-hash.ts";
import { PROTOCOL_HASH as SERVER } from "../src/protocol.gen.ts";

test("server and app carry the protocol hash of the current wire, router and inputs", async () => {
  const current = await computeProtocolHash();
  // A failure here means a protocol file changed: run `bun run gen:protocol`
  // and rebuild both sides (the app's handshake would refuse the old sidecar).
  expect(SERVER).toBe(current);
  expect(APP).toBe(current);
});
