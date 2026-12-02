// End-to-end through the real stack: `nsh test` builds its runner with
// `ext/angel-native`, which spawns the compiled sidecar
// (packages/server/dist/angel-server); the UI talks tRPC over its stdio.
//
// Environment (see package.json scripts):
//   ANGEL_DATA_DIR      a fresh data directory
//   ANGEL_E2E_CWD       an absolute folder (a git work tree) the session runs in
//   ANGEL_E2E_AGENT     the agent's runtime id (default: oar's scripted runtime,
//                       which needs ANGEL_SERVER_ARGS=--scripted-runtime)
//   ANGEL_E2E_MODEL     a model id from the agent's list (default: the agent's own default)
//   ANGEL_E2E_PROMPT    what to send
//   ANGEL_E2E_SHOTS     a directory for screenshots (on a real target)
import { expect, open, test } from "nsh/test";

// The ANGEL_E2E_* variables reach the test through nsh.json's `capabilities.process.env`.
const env = (name: string, fallback = "") => process.env[name] ?? fallback;

test("new session → message → text → a tool call → turn ends", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820 });
  const shots = env("ANGEL_E2E_SHOTS");
  const shot = async (name: string) => {
    if (shots) await app.screenshot(`${shots}/${name}.png`);
  };
  await app.waitFor("text:connected", { timeout: 30_000 });

  const agent = `id:agent:${env("ANGEL_E2E_AGENT", "scripted")}`;
  await app.waitFor(agent, { timeout: 30_000 });
  await app.press(agent);
  const model = env("ANGEL_E2E_MODEL");
  if (model) {
    await app.waitFor(`id:model:${model}`, { timeout: 30_000 });
    await app.press(`id:model:${model}`);
  }
  await app.clear("id:cwd");
  await app.type("id:cwd", env("ANGEL_E2E_CWD", "/tmp"));
  await shot("1-ready");

  await app.type("id:composer", env("ANGEL_E2E_PROMPT", "hello there"));
  await app.press("id:send");
  await app.waitFor("id:user-message", { timeout: 60_000 });
  await app.waitFor("id:tool-card", { timeout: 180_000 });
  await shot("2-tool");
  await app.waitFor("id:send", { timeout: 240_000 });
  await app.waitFor("id:assistant-text", { timeout: 10_000 });
  await shot("3-done");
  expect(app.count("id:session-row")).toBeGreaterThan(0);
  console.log(JSON.stringify(app.texts()));
}, 300_000);

// oar's scripted runtime only (ANGEL_SERVER_ARGS=--scripted-runtime): a prompt with
// `[slow]` waits after its tool call until it is aborted.
test("while a turn runs: steer, then stop", async () => {
  if (env("ANGEL_E2E_AGENT", "scripted") !== "scripted") return;
  const app = await open("./App.tsx", { width: 1280, height: 820 });
  await app.waitFor("text:connected", { timeout: 30_000 });
  await app.waitFor("id:agent:scripted", { timeout: 30_000 });
  await app.press("id:agent:scripted");
  await app.clear("id:cwd");
  await app.type("id:cwd", env("ANGEL_E2E_CWD", "/tmp"));
  await app.type("id:composer", "take your time [slow]");
  await app.press("id:send");
  await app.waitFor("id:tool-card", { timeout: 30_000 });
  await app.waitFor("id:abort", { timeout: 10_000 });
  expect(app.shows("id:steer")).toBe(true); // the scripted runtime can steer
  await app.type("id:composer", "and be brief");
  await app.press("id:steer");
  await app.waitFor("text:and be brief", { timeout: 10_000 });
  await app.press("id:abort");
  await app.waitFor("id:send", { timeout: 30_000 });
  await app.waitFor("text:turn aborted", { timeout: 10_000 });
}, 120_000);
