import { expect, open, test } from "nsh/test";

const env = (name: string, fallback = "") => process.env[name] ?? fallback;

test("capture UI restoration screenshots", async () => {
  if (env("ANGEL_CAPTURE_UI") !== "1") return;
  const shots = env("ANGEL_E2E_SHOTS");
  if (!shots) throw new Error("ANGEL_E2E_SHOTS is required");

  const app = await open("../App.tsx", { width: 1440, height: 900, colorScheme: "light" });
  await app.waitFor("id:connected-dot", { timeout: 30_000 });
  await app.waitFor("text:Claude Code · Sonnet", { timeout: 15_000 });
  await app.waitFor("text:2 未发送", { timeout: 15_000 });
  await app.wait(300);

  // 1. Empty state (light, 1440x900)
  await app.screenshot(`${shots}/empty-state.png`);

  // 2. Model popover open
  await app.press("id:model-btn");
  await app.waitFor("id:model-menu", { timeout: 5_000 });
  await app.wait(250);
  await app.screenshot(`${shots}/model-popover.png`);
  await app.keyboard.press("escape");
  await app.waitFor("id:model-menu", { state: "gone", timeout: 5_000 });

  // 3. Open seeded "修复 math.test.js" session (desktop light)
  await app.press("text:修复 math.test.js");
  await app.waitFor("id:read-group-chip", { timeout: 15_000 });
  await app.waitFor("id:turn-meta", { timeout: 15_000 });
  await app.wait(400);
  await app.screenshot(`${shots}/desktop-light.png`);

  // 4. Desktop dark mode (same view)
  await app.press("id:theme-toggle");
  await app.wait(400);
  await app.screenshot(`${shots}/desktop-dark.png`);

  // Switch back to light, scroll to top of seeded stream, expand thinking block, and snap thinking-raw.png
  await app.press("id:theme-toggle");
  await app.wait(250);
  await app.scroll("id:read-group-chip", -900);
  await app.wait(300);
  await app.waitFor("id:think-toggle", { timeout: 5_000 });
  await app.press("id:think-toggle");
  await app.waitFor("id:think-body", { timeout: 5_000 });
  await app.wait(250);
  await app.screenshot(`${shots}/thinking-raw.png`);
  await app.press("id:think-toggle");
  await app.waitFor("id:think-body", { state: "gone", timeout: 5_000 });

  // 5. Resize to 390x844 mobile/narrow viewport
  await app.setViewport(390, 844);
  await app.wait(400);
  await app.screenshot(`${shots}/mobile-390.png`);
}, 180_000);

test("capture live queue tray closeup", async () => {
  if (env("ANGEL_CAPTURE_UI") !== "1") return;
  const shots = env("ANGEL_E2E_SHOTS");
  if (!shots) throw new Error("ANGEL_E2E_SHOTS is required");

  const app = await open("../App.tsx", { width: 1440, height: 900, colorScheme: "light" });
  await app.waitFor("id:connected-dot", { timeout: 30_000 });
  await app.waitFor("id:model-btn", { timeout: 10_000 });
  await app.press("id:model-btn");
  await app.waitFor("id:more-agents-toggle", { timeout: 5_000 });
  await app.press("id:more-agents-toggle");
  await app.waitFor("id:agent:scripted", { timeout: 10_000 });
  await app.press("id:agent:scripted");

  await app.press("id:project-picker-btn");
  await app.waitFor("id:cwd", { timeout: 5_000 });
  await app.clear("id:cwd");
  await app.type("id:cwd", env("ANGEL_E2E_CWD", "/tmp"));
  await app.press("id:cwd-apply");

  await app.type("id:composer", "Now add a test for an empty array. [slow]");
  await app.press("id:send");
  await app.waitFor("id:abort", { timeout: 30_000 });

  await app.press("id:mode-queue");
  await app.waitFor("text:加入队列，本回合结束后发送…", { timeout: 5_000 });

  await app.type("id:composer", "再加一个负数的测试");
  await app.press("id:send");
  await app.type("id:composer", "最后提交一个 commit");
  await app.press("id:send");
  await app.waitFor("id:queue-item:1", { timeout: 10_000 });

  // Toggle back to Steer mode to match gist's Steer active + 2 queued items preview
  await app.press("id:mode-steer");
  await app.waitFor("text:追加指令会插入当前回合（steer）…", { timeout: 5_000 });
  await app.wait(300);
  expect(app.shows("id:queue")).toBe(true);
  await app.screenshot(`${shots}/queue-raw.png`);

  await app.press("id:abort");
  await app.waitFor("text:回合已中止", { timeout: 15_000 });
}, 180_000);
