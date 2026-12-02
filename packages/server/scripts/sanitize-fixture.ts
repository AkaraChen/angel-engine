/**
 * Turns a recorded journal into a test fixture: drops each frame's `native`
 * payload (the runtime's own words: its init lists the machine's plugins,
 * paths and settings) and rewrites the working directory and home paths.
 * The view folds only read the parsed `events`, so the fixture folds the same.
 *
 *   bun scripts/sanitize-fixture.ts <in.jsonl> <out.jsonl> <cwd>
 */
import { homedir } from "node:os";
import { parseJournal } from "../src/store/journal.ts";

const [input, output, cwd] = process.argv.slice(2);
if (!input || !output || !cwd) throw new Error("usage: sanitize-fixture <in.jsonl> <out.jsonl> <cwd>");
const lines = parseJournal(await Bun.file(input).text()).map((record) => {
  const copy = structuredClone(record) as { kind: string; body: Record<string, unknown> };
  if (copy.kind === "frame") copy.body.native = null;
  return JSON.stringify(copy).replaceAll(cwd, "/work").replaceAll(homedir(), "/home/user");
});
await Bun.write(output, `${lines.join("\n")}\n`);
console.log(`${lines.length} records → ${output}`);
