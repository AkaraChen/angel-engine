import { createHash } from "node:crypto";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

export const protocolFiles = {
  /** What defines the protocol: change any of these and both sides must be rebuilt. */
  inputs: ["src/wire.ts", "src/schemas.ts", "src/services.ts", "src/router.ts"].map((f) => join(root, f)),
  outputs: [join(root, "src/protocol.gen.ts"), join(root, "../../apps/desktop/src/protocol.gen.ts")],
};

export async function computeProtocolHash(): Promise<string> {
  const hash = createHash("sha256");
  for (const file of protocolFiles.inputs) {
    hash.update(file.slice(root.length));
    hash.update("\0");
    hash.update((await Bun.file(file).text()).replace(/\r\n/g, "\n"));
    hash.update("\0");
  }
  const pkg = await Bun.file(join(root, "package.json")).json();
  hash.update(`oar@${pkg.dependencies["@botiverse/oar"]} trpc@${pkg.dependencies["@trpc/server"]}`);
  return hash.digest("hex").slice(0, 16);
}
