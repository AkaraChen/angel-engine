// A real agent run through the whole stack, for the screenshots of task #594:
// the app (GTK) → angel-native → dist/angel-server → oar's Claude adapter → the
// `claude` CLI, in a demo repository with a failing test (made by
// scripts/capture-screenshots.ts). Nothing here is seeded or injected: every
// message, card, queue entry and model on screen comes from that run.
// Only runs with ANGEL_REAL_RUN=1.
import { open, test } from "nsh/test";

const env = (name: string, fallback = "") => process.env[name] ?? fallback;

const PROMPT =
  "math.test.js 里有失败的测试。请严格按顺序：1) 先用 Bash 运行 `node math.test.js`（会失败，先看失败输出）；" +
  "2) 读 math.js 和 math.test.js；3) math.js 里有两个互不相关的 bug（subtract 和 average），" +
  "请用两次独立的 Edit 分别修复，不要一次改完；4) 再用 Bash 运行 `node math.test.js` 确认全部通过。最后用一两句中文总结。";
const QUEUED = [
  "再在 math.test.js 里给 multiply 加一个“两个负数相乘”的测试用例，然后运行 node math.test.js 确认通过。",
  "最后运行 git diff --stat，用一句话总结所有改动。",
];

test("real Claude Code run: shell + edits + queue, screenshots", async () => {
  if (env("ANGEL_REAL_RUN") !== "1") return;
  const shots = env("ANGEL_E2E_SHOTS");
  const scheme = env("ANGEL_REAL_SCHEME", "light") === "dark" ? "dark" : "light";
  const model = env("ANGEL_E2E_MODEL", "sonnet");
  const cwd = env("ANGEL_E2E_CWD");
  if (!shots || !cwd) throw new Error("ANGEL_E2E_SHOTS and ANGEL_E2E_CWD are required");
  const shot = (name: string) => app.screenshot(`${shots}/${scheme}-${name}.png`);

  const app = await open("../App.tsx", { width: 1440, height: 900, colorScheme: scheme });
  await app.waitFor("id:connected-dot", { timeout: 30_000 });
  await app.waitFor("id:model-btn", { timeout: 10_000 });

  // The model popover: the list `runtime.models` got from the claude CLI.
  await app.press("id:model-btn");
  await app.waitFor(`id:menu-model:claude:${model}`, { timeout: 60_000 });
  await app.wait(300);
  await shot("01-model-popover");
  await app.press(`id:menu-model:claude:${model}`);
  await app.waitFor("id:model-menu", { state: "gone", timeout: 5_000 });

  // The demo repository as the project (project.open).
  await app.press("id:project-picker-btn");
  await app.waitFor("id:cwd", { timeout: 10_000 });
  await app.clear("id:cwd");
  await app.type("id:cwd", cwd);
  await app.press("id:cwd-apply");

  // session.create + session.prompt.
  await app.type("id:composer", PROMPT);
  await app.press("id:send");
  await app.waitFor("id:user-message", { timeout: 60_000 });
  await app.waitFor("id:session-status", { timeout: 60_000 });
  await app.waitFor("id:tool-card", { timeout: 180_000 });
  await app.wait(1200);
  await shot("02-streaming");

  // Two follow-ups queued while the turn runs (session.queue), shown by the queue tray.
  await app.press("id:mode-queue");
  for (const text of QUEUED) {
    await app.type("id:composer", text);
    await app.press("id:send");
  }
  await app.waitFor("id:queue-item:1", { timeout: 20_000 });
  await app.wait(300);
  await shot("03-queue");

  // All three turns end (the queue drains into turns two and three).
  await app.waitFor("id:queue", { state: "gone", timeout: 900_000 });
  await app.waitFor("id:session-status", { state: "gone", timeout: 900_000 });
  await app.waitFor("id:turn-meta", { timeout: 60_000 });
  await app.wait(800);
  await shot("04-done");

  // Back to the top of turn one: the failing `node math.test.js` card (exit 1), the
  // read chip (expanded), the first edit's DiffView.
  await app.scroll("id:conversation", -2_600);
  await app.press("id:read-group-chip");
  await app.waitFor("id:read-group-detail", { timeout: 5_000 });
  await app.wait(400);
  await shot("05-cmd-failed-edit");

  // Further down: both edits of math.js and the passing re-run.
  await app.scroll("id:conversation", 420);
  await app.wait(400);
  await shot("06-edits-cmd-ok");
  await app.scroll("id:conversation", 420);
  await app.wait(400);
  await shot("07-turn-end");

  if (scheme === "dark") {
    await app.scroll("id:conversation", 2_600);
    await app.setViewport(390, 844);
    await app.wait(600);
    await shot("08-narrow-390");
  } else {
    // ⌘K: session.search over the inputs sent.
    await app.press("id:sidebar-search");
    await app.type("id:search-input", "负数相乘");
    await app.waitFor("id:search-snippet", { timeout: 10_000 });
    await app.wait(300);
    await shot("08-search");
    await app.keyboard.press("escape");
  }
}, 1_200_000);
