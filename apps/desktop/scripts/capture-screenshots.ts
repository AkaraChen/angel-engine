#!/usr/bin/env bun
/**
 * Screenshots from a real agent run (task #594), never from seeded data:
 * makes a demo repository with a failing test (math.js has two bugs), then runs
 * `scripts/real-run.test.tsx` on the GTK desktop target under Xvfb + dbus, once
 * in light and once in dark, each against a fresh copy of the repository and
 * a fresh data directory. The app spawns the compiled sidecar, which drives
 * the real `claude` CLI through oar. PNGs go to `apps/desktop/docs/real/`.
 *
 *   bun run --filter @angel-engine/server build
 *   bun scripts/capture-screenshots.ts [light|dark ...]   # MODEL=sonnet by default
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const desktopDir = join(import.meta.dir, "..");
const outDir = join(desktopDir, "docs/real");
mkdirSync(outDir, { recursive: true });
const schemes = process.argv.slice(2).filter((a) => a === "light" || a === "dark");

const MATH_JS = `// Small math helpers.
function add(a, b) {
  return a + b;
}

function subtract(a, b) {
  return a + b;
}

function multiply(a, b) {
  return a * b;
}

function average(values) {
  if (values.length === 0) return 0;
  let total = 0;
  for (const v of values) total += v;
  return total / (values.length - 1);
}

module.exports = { add, subtract, multiply, average };
`;

const MATH_TEST_JS = `const assert = require("node:assert");
const { add, subtract, multiply, average } = require("./math");

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log("ok   " + name);
  } catch (error) {
    failed++;
    console.log("FAIL " + name + ": " + error.message);
  }
}

check("add", () => assert.strictEqual(add(2, 3), 5));
check("subtract", () => assert.strictEqual(subtract(5, 3), 2));
check("multiply", () => assert.strictEqual(multiply(4, 3), 12));
check("average", () => assert.strictEqual(average([2, 4, 6]), 4));
check("average of empty", () => assert.strictEqual(average([]), 0));

console.log(failed === 0 ? "all tests passed" : failed + " test(s) failed");
process.exitCode = failed === 0 ? 0 : 1;
`;

function demoRepo(root: string): string {
  const dir = join(root, "math-demo");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), `${JSON.stringify({ name: "math-demo", version: "1.0.0", private: true, scripts: { test: "node math.test.js" } }, null, 2)}\n`);
  writeFileSync(join(dir, "math.js"), MATH_JS);
  writeFileSync(join(dir, "math.test.js"), MATH_TEST_JS);
  writeFileSync(join(dir, "README.md"), "# math-demo\n\nRun `node math.test.js`.\n");
  for (const args of [["init", "-q"], ["add", "."], ["-c", "user.name=demo", "-c", "user.email=demo@example.invalid", "commit", "-qm", "init"]]) {
    Bun.spawnSync(["git", ...args], { cwd: dir });
  }
  return dir;
}

for (const scheme of schemes.length > 0 ? schemes : ["light", "dark"]) {
  const work = mkdtempSync(join(tmpdir(), `angel-real-${scheme}-`));
  const dataDir = join(work, "data");
  const cwd = demoRepo(join(work, "code"));
  console.log(`[${scheme}] data ${dataDir}  repo ${cwd}`);
  const proc = Bun.spawnSync(
    ["xvfb-run", "-a", "-s", "-screen 0 1600x1000x24", "dbus-run-session", "--", "nsh", "test", "scripts/real-run.test.tsx", "--target", "linux"],
    {
      cwd: desktopDir,
      env: {
        ...process.env,
        GTK_A11Y: "none",
        NO_AT_BRIDGE: "1",
        ANGEL_REAL_RUN: "1",
        ANGEL_REAL_SCHEME: scheme,
        ANGEL_DATA_DIR: dataDir,
        ANGEL_E2E_CWD: cwd,
        ANGEL_E2E_SHOTS: outDir,
        ANGEL_E2E_MODEL: process.env.MODEL ?? "sonnet",
      },
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  console.log(`[${scheme}] git diff --stat of the demo repository after the run:`);
  console.log(Bun.spawnSync(["git", "diff", "--stat"], { cwd }).stdout.toString());
  if (proc.exitCode !== 0) throw new Error(`[${scheme}] nsh test exited with ${proc.exitCode}; data left in ${work}`);
}
console.log("Screenshots saved to:", outDir);
