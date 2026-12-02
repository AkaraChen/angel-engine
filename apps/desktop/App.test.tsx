// End-to-end UI tests through the real stack: `nsh test` links `ext/angel-native`,
// spawns `packages/server/dist/angel-server` (with `--scripted-runtime` by default),
// and communicates via tRPC over stdio.
import { expect, open, test, type App } from "nsh/test";

const env = (name: string, fallback = "") => process.env[name] ?? fallback;

async function selectAgentAndCwd(app: App, agent: string, model: string, cwd: string) {
  await app.waitFor("id:connected-dot", { timeout: 30_000 });
  await app.waitFor("id:model-btn", { timeout: 10_000 });
  await app.press("id:model-btn");
  await app.waitFor("id:model-menu", { timeout: 10_000 });

  if (agent === "claude") {
    const modelId = model || "sonnet";
    await app.waitFor(`id:menu-model:claude:${modelId}`, { timeout: 10_000 });
    await app.press(`id:menu-model:claude:${modelId}`);
  } else {
    await app.waitFor("id:more-agents-toggle", { timeout: 10_000 });
    await app.press("id:more-agents-toggle");
    await app.waitFor(`id:agent:${agent}`, { timeout: 10_000 });
    await app.press(`id:agent:${agent}`);
  }

  await app.press("id:project-picker-btn");
  await app.waitFor("id:cwd", { timeout: 10_000 });
  await app.clear("id:cwd");
  await app.type("id:cwd", cwd);
  await app.press("id:cwd-apply");
}

test("新建会话 → 思考过程折叠展开 → 工具卡 → 回合结束", async () => {
  const app = await open("./App.tsx", { width: 1440, height: 900 });
  const shots = env("ANGEL_E2E_SHOTS");
  const shot = async (name: string) => {
    if (shots) await app.screenshot(`${shots}/${name}.png`);
  };

  const agent = env("ANGEL_E2E_AGENT", "scripted");
  const model = env("ANGEL_E2E_MODEL");
  const cwd = env("ANGEL_E2E_CWD", "/tmp");
  await selectAgentAndCwd(app, agent, model, cwd);
  await shot("1-ready");

  const prompt = env("ANGEL_E2E_PROMPT", "hello there");
  await app.type("id:composer", prompt);
  await app.press("id:send");
  await app.waitFor("id:user-message", { timeout: 60_000 });
  await app.waitFor("id:tool-card", { timeout: 180_000 });
  await shot("2-tool");
  await app.waitFor("id:assistant-text", { timeout: 240_000 });
  await app.waitFor("id:turn-meta", { timeout: 60_000 });
  await shot("3-done");

  if (app.shows("id:think-toggle")) {
    expect(app.shows("id:think-body")).toBe(false);
    expect(app.texts().join("\n")).not.toContain(`reading: ${prompt}`);
    await app.press("id:think-toggle");
    await app.waitFor("id:think-body", { timeout: 5_000 });
    expect(app.shows("id:think-body")).toBe(true);
    expect(app.texts().join("\n")).toContain(`reading: ${prompt}`);
    await app.press("id:think-toggle");
    await app.waitFor("id:think-body", { state: "gone", timeout: 5_000 });
    expect(app.shows("id:think-body")).toBe(false);
  }

  expect(app.count("id:session-row")).toBeGreaterThan(0);
}, 300_000);

test("模型浮层开关与更多 agent 切换", async () => {
  if (env("ANGEL_E2E_AGENT", "scripted") !== "scripted") return;
  const app = await open("./App.tsx", { width: 1440, height: 900 });
  await app.waitFor("id:connected-dot", { timeout: 30_000 });
  expect(app.shows("id:model-menu")).toBe(false);

  await app.press("id:model-btn");
  await app.waitFor("id:model-menu", { timeout: 5_000 });
  const menuTexts = app.texts().join("\n");
  expect(menuTexts).toContain("Claude Code");
  expect(menuTexts).toContain("Codex");
  expect(menuTexts).toContain("更多 agent");

  await app.press("id:more-agents-toggle");
  await app.waitFor("id:more-agents-list", { timeout: 5_000 });
  await app.waitFor("id:agent:scripted", { timeout: 10_000 });
  expect(app.shows("id:agent:scripted")).toBe(true);
  // No made-up model names: a runtime without a model list says why.
  expect(app.texts().join("\n")).not.toContain("GPT-6-Luna");
  const moreTexts = app.texts().join("\n");
  expect(moreTexts).toContain("OpenCode");
  expect(moreTexts).toContain("Kimi Code");
  await app.press("id:agent:scripted");
  await app.waitFor("id:model-menu", { state: "gone", timeout: 5_000 });

  await app.press("id:model-btn");
  await app.waitFor("id:model-menu", { timeout: 5_000 });
  await app.keyboard.press("escape");
  await app.waitFor("id:model-menu", { state: "gone", timeout: 5_000 });
}, 60_000);

test("⌥⏎ 在 Steer 与排队之间切换（断言提示行与提交行为）", async () => {
  if (env("ANGEL_E2E_AGENT", "scripted") !== "scripted") return;
  const app = await open("./App.tsx", { width: 1440, height: 900 });
  await selectAgentAndCwd(app, "scripted", "", env("ANGEL_E2E_CWD", "/tmp"));

  await app.type("id:composer", "take your time [slow]");
  await app.press("id:send");
  await app.waitFor("id:tool-card", { timeout: 30_000 });
  await app.waitFor("id:abort", { timeout: 10_000 });
  await app.waitFor("text:追加指令会插入当前回合（steer）…", { timeout: 5_000 });

  await app.keyboard.press("alt+enter");
  await app.waitFor("text:加入队列，本回合结束后发送…", { timeout: 5_000 });
  await app.type("id:composer", "queued via alt-enter");
  await app.press("id:send");
  await app.waitFor("id:queue", { timeout: 10_000 });
  await app.waitFor("text:queued via alt-enter", { timeout: 10_000 });
  expect(app.shows("id:queue-item:0")).toBe(true);

  await app.keyboard.press("alt+enter");
  await app.waitFor("text:追加指令会插入当前回合（steer）…", { timeout: 5_000 });
  await app.type("id:composer", "steered via alt-enter");
  await app.press("id:send");
  await app.waitFor("text:steered via alt-enter", { timeout: 10_000 });
  expect(app.shows("id:queue-item:1")).toBe(false);

  await app.press("id:abort");
  await app.waitFor("text:回合已中止", { timeout: 15_000 });
}, 120_000);

test("排队区三个按钮：撤回、编辑、立即发送", async () => {
  if (env("ANGEL_E2E_AGENT", "scripted") !== "scripted") return;
  const app = await open("./App.tsx", { width: 1440, height: 900 });
  await selectAgentAndCwd(app, "scripted", "", env("ANGEL_E2E_CWD", "/tmp"));

  await app.type("id:composer", "slow turn for queue buttons [slow]");
  await app.press("id:send");
  await app.waitFor("id:tool-card", { timeout: 30_000 });
  await app.waitFor("id:abort", { timeout: 10_000 });

  await app.press("id:mode-queue");
  await app.waitFor("text:加入队列，本回合结束后发送…", { timeout: 5_000 });

  for (const msg of ["first queued", "second queued", "third queued"]) {
    await app.type("id:composer", msg);
    await app.press("id:send");
  }
  await app.waitFor("id:queue-item:2", { timeout: 10_000 });

  await app.press("id:queue-withdraw:0");
  await app.waitFor("id:queue-item:2", { state: "gone", timeout: 10_000 });
  expect(app.texts().join("\n")).not.toContain("first queued");

  await app.press("id:queue-edit:0");
  await app.waitFor("id:queue-item:1", { state: "gone", timeout: 10_000 });
  expect(app.value("id:composer")).toBe("second queued");
  await app.clear("id:composer");

  await app.press("id:queue-send-now:0");
  await app.waitFor("id:queue", { state: "gone", timeout: 10_000 });
  await app.waitFor("text:third queued", { timeout: 10_000 });

  await app.keyboard.press("escape");
  await app.waitFor("text:回合已中止", { timeout: 15_000 });
}, 120_000);

test("390 窄屏抽屉与浅色深色切换", async () => {
  if (env("ANGEL_E2E_AGENT", "scripted") !== "scripted") return;
  const app = await open("./App.tsx", { width: 390, height: 844 });
  await app.waitFor("id:theme-toggle", { timeout: 30_000 });
  expect(app.shows("id:sidebar-toggle")).toBe(true);
  expect(app.shows("id:new-session")).toBe(false);

  await app.press("id:sidebar-toggle");
  await app.waitFor("id:new-session", { timeout: 5_000 });
  await app.keyboard.press("escape");
  await app.waitFor("id:new-session", { state: "gone", timeout: 5_000 });

  await app.press("id:theme-toggle");
  await app.waitFor("id:theme-toggle", { timeout: 5_000 });
}, 60_000);

test("⌘K 搜索走 session.search：命中第二轮输入（不在标题里），点开会话", async () => {
  if (env("ANGEL_E2E_AGENT", "scripted") !== "scripted") return;
  const app = await open("./App.tsx", { width: 1440, height: 900 });
  await selectAgentAndCwd(app, "scripted", "", env("ANGEL_E2E_CWD", "/tmp"));

  await app.type("id:composer", "first turn for search");
  await app.press("id:send");
  await app.waitFor("id:turn-meta", { timeout: 30_000 });
  await app.type("id:composer", "zebra-needle only in the second input");
  await app.press("id:send");
  await app.waitFor("text:zebra-needle only in the second input", { timeout: 30_000 });
  await app.waitFor("id:abort", { state: "gone", timeout: 30_000 });

  await app.press("id:new-session");
  await app.waitFor("id:empty-greeting", { timeout: 5_000 });
  await app.press("id:sidebar-search");
  await app.waitFor("id:search-dialog", { timeout: 5_000 });
  await app.type("id:search-input", "zebra-needle");
  await app.waitFor("id:search-snippet", { timeout: 10_000 });
  expect(app.texts().join("\n")).toContain("zebra-needle only in the second input");
  expect(app.count("id:search-hit")).toBe(1);
  await app.press("id:search-hit");
  await app.waitFor("id:search-dialog", { state: "gone", timeout: 5_000 });
  await app.waitFor("text:first turn for search", { timeout: 10_000 });

  await app.press("id:sidebar-search");
  await app.type("id:search-input", "no-such-thing-anywhere");
  await app.waitFor("text:没有匹配的会话", { timeout: 10_000 });
}, 120_000);
