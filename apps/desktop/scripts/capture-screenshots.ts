#!/usr/bin/env bun
/**
 * Seeds a realistic synthetic data directory (matching the reference gist's math.js
 * trajectory + multi-project sidebar + unsent badge) and runs `scripts/screenshots.test.tsx`
 * on the real GTK 4 desktop target under Xvfb + dbus, saving PNGs to `apps/desktop/docs/ui/`.
 */
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const desktopDir = join(import.meta.dir, "..");
const outDir = join(desktopDir, "docs/ui");
mkdirSync(outDir, { recursive: true });

const work = mkdtempSync(join(tmpdir(), "angel-shots-"));
const dataDir = join(work, "data");
const webAppDir = join(work, "home/code/web-app");
const apiDir = join(work, "home/code/api");
mkdirSync(join(dataDir, "sessions"), { recursive: true });
mkdirSync(webAppDir, { recursive: true });
mkdirSync(apiDir, { recursive: true });

const now = Date.now();
const HOUR = 3_600_000;
const DAY = 86_400_000;

const db = new Database(join(dataDir, "app.db"), { create: true, strict: true });
db.exec("PRAGMA journal_mode = WAL;");
db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    lastOpenedAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    projectId TEXT NOT NULL REFERENCES projects(id),
    runtime TEXT NOT NULL,
    model TEXT,
    nativeSessionId TEXT,
    title TEXT,
    opens INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    archivedAt INTEGER
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const projWebId = "proj-web-app";
const projApiId = "proj-api-server";
db.query("INSERT INTO projects (id, path, name, createdAt, lastOpenedAt) VALUES (?, ?, ?, ?, ?)").run(
  projWebId,
  webAppDir,
  "web-app",
  now - 10 * DAY,
  now,
);
db.query("INSERT INTO projects (id, path, name, createdAt, lastOpenedAt) VALUES (?, ?, ?, ?, ?)").run(
  projApiId,
  apiDir,
  "api-server",
  now - 10 * DAY,
  now - 2 * HOUR,
);

db.query("INSERT INTO settings (key, value) VALUES (?, ?)").run("lastRuntime", JSON.stringify("claude"));
db.query("INSERT INTO settings (key, value) VALUES (?, ?)").run("lastModel:claude", JSON.stringify("sonnet"));
db.query("INSERT INTO settings (key, value) VALUES (?, ?)").run("lastCwd", JSON.stringify(webAppDir));

const mathSessionId = "11111111-1111-4111-8111-111111111111";
const zodSessionId = "22222222-2222-4222-8222-222222222222";
const perfSessionId = "33333333-3333-4333-8333-333333333333";
const nextSessionId = "44444444-4444-4444-8444-444444444444";
const ordersSessionId = "55555555-5555-4555-8555-555555555555";
const redisSessionId = "66666666-6666-4666-8666-666666666666";
const openApiSessionId = "77777777-7777-4777-8777-777777777777";

const insertSession = db.query(
  `INSERT INTO sessions (id, projectId, runtime, model, nativeSessionId, title, opens, createdAt, updatedAt, archivedAt)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
);

insertSession.run(mathSessionId, projWebId, "claude", "sonnet", null, "修复 math.test.js", 1, now - 5 * 60_000, now - 10_000);
insertSession.run(zodSessionId, projWebId, "codex", "gpt-5", null, "把表单迁移到 zod v4", 1, now - 2 * HOUR, now - HOUR);
insertSession.run(perfSessionId, projWebId, "claude", "sonnet", null, "Dashboard 性能分析", 1, now - 2 * DAY, now - DAY);
insertSession.run(nextSessionId, projWebId, "opencode", null, null, "升级 Next 16", 1, now - 4 * DAY, now - 3 * DAY);
insertSession.run(ordersSessionId, projApiId, "codex", "gpt-5", null, "给 /orders 加分页", 1, now - 3 * HOUR, now - 2 * HOUR);
insertSession.run(redisSessionId, projApiId, "kimi", null, null, "排查 Redis 连接泄漏", 1, now - 6 * DAY, now - 5 * DAY);
insertSession.run(openApiSessionId, projApiId, "claude", "sonnet", null, "写 OpenAPI 文档", 1, now - 8 * DAY, now - 7 * DAY);
db.close();

// Write synthetic RawEvent journal for "修复 math.test.js"
function makeRecords(sessionId: string, build: (emit: (rec: Record<string, unknown>) => void) => void): string {
  let seq = 0;
  let ts = now - 120_000;
  const lines: string[] = [];
  build((rec) => {
    lines.push(
      JSON.stringify({
        sessionId,
        agentPath: [],
        seq: seq++,
        receivedAt: (ts += 500),
        ...rec,
      }),
    );
  });
  return `${lines.join("\n")}\n`;
}

const mathJsonl = makeRecords(mathSessionId, (emit) => {
  const promptReq = "req-open-prompt";
  const inputId = "aaaaaaaa-0000-4000-8000-000000000001";
  emit({ kind: "request", id: "req-open", direction: "toRuntime", body: { kind: "open", placement: "auto" } });
  emit({ kind: "response", requestId: "req-open", body: { kind: "opened", placement: "in_process" } });
  emit({
    kind: "request",
    id: promptReq,
    direction: "toRuntime",
    body: {
      kind: "prompt",
      input: "math.test.js fails. Run it with node, fix the bug in math.js, and run it again to confirm.",
      inputId,
    },
  });
  emit({ kind: "response", requestId: promptReq, body: { kind: "accepted" } });
  emit({ kind: "frame", body: { type: "turn_active", native: {}, events: [{ kind: "turn_active", inputId }, { kind: "model", model: "sonnet" }] } });

  // Thinking + initial text
  emit({
    kind: "frame",
    body: {
      type: "assistant",
      native: {},
      events: [
        { kind: "reasoning", messageId: "m1", content: { kind: "text", text: "Let me read the files and run the test to see the failure…" } },
        { kind: "text_delta", messageId: "m2", text: "I'll start by looking at the test file and the source, then run the test to see the failure." },
      ],
    },
  });

  // 2 inspection commands + 3 consecutive Read calls (which merge into one chip!)
  const toolCall = (callId: string, tool: string, inputObj: unknown, output: string, result: "ok" | "failed" = "ok", exitCode?: number) => {
    const input = JSON.stringify(inputObj);
    emit({ kind: "frame", body: { type: "tool_use", native: {}, events: [{ kind: "tool_call_started", callId, tool, input }] } });
    emit({ kind: "frame", body: { type: "tool_input", native: {}, events: [{ kind: "tool_call_input", callId, input }] } });
    emit({
      kind: "frame",
      body: {
        type: "tool_result",
        native: {},
        events: [
          {
            kind: "tool_call_ended",
            callId,
            content: [{ type: "text", text: output }],
            result,
            ...(exitCode !== undefined ? { exitCode } : {}),
          },
        ],
      },
    });
  };

  toolCall("c1", "Bash", { command: "ls -la …/repo-claude", description: "List files in repo" }, "math.js\nmath.test.js\npackage.json", "ok", 0);
  toolCall("c2", "Bash", { command: "node --version && git log --oneline -1", description: "Check node version" }, "v22.11.0\n8a2f1c0 init", "ok", 0);
  toolCall("c3", "Read", { file_path: `${webAppDir}/math.js` }, "export function avg(xs) { ... }");
  toolCall("c4", "Read", { file_path: `${webAppDir}/math.test.js` }, "assert.equal(avg([2, 4, 6]), 4);");
  toolCall("c5", "Read", { file_path: `${webAppDir}/package.json` }, "{\"name\":\"web-app\"}");

  emit({
    kind: "frame",
    body: {
      type: "assistant",
      native: {},
      events: [
        {
          kind: "text_delta",
          messageId: "m3",
          text: "The bug is visible already: the loop condition `i <= xs.length` reads one past the end, so `sum` becomes `NaN`. Let me confirm by running the test first.",
        },
      ],
    },
  });

  toolCall(
    "c6",
    "Bash",
    { command: 'node math.test.js; echo "exit: $?"', description: "运行失败测试" },
    "AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:\n\nNaN !== 4\n\n    at file:///…/repo-claude/math.test.js:3:8\nexit: 1",
    "failed",
    1,
  );

  emit({
    kind: "frame",
    body: {
      type: "assistant",
      native: {},
      events: [{ kind: "text_delta", messageId: "m4", text: "Failure confirmed — `NaN !== 4`. Fixing the off-by-one loop bound:" }],
    },
  });

  toolCall(
    "c7",
    "Edit",
    {
      file_path: `${webAppDir}/math.js`,
      old_string: "  for (let i = 0; i <= xs.length; i++) sum += xs[i];",
      new_string: "  for (let i = 0; i < xs.length; i++) sum += xs[i];",
    },
    "Updated math.js",
  );

  toolCall(
    "c8",
    "Bash",
    { command: 'node math.test.js; echo "exit: $?"', description: "修复后重跑测试" },
    "ok\nexit: 0",
    "ok",
    0,
  );

  emit({
    kind: "frame",
    body: {
      type: "assistant",
      native: {},
      events: [
        {
          kind: "text_delta",
          messageId: "m5",
          text:
            "Fixed and verified.\n\n**Bug** (`math.js:3`): the loop bound was `i <= xs.length`, so it read one element past the end. `xs[xs.length]` is `undefined`, making `sum` `NaN`, and `NaN / 3` stayed `NaN`, which failed the assertion `NaN !== 4`.\n\n**Change:** `i <= xs.length` → `i < xs.length`.",
        },
      ],
    },
  });

  emit({
    kind: "frame",
    body: {
      type: "result",
      native: {},
      events: [
        {
          kind: "usage",
          usage: {
            context: { tokens: 27000, contextWindow: 1000000, percent: 3 },
            tokens: { input: 27000, output: 1200 },
          },
        },
        { kind: "turn_ended", outcome: { kind: "completed" }, inputId },
      ],
    },
  });
});

mkdirSync(join(dataDir, "sessions", mathSessionId), { recursive: true });
writeFileSync(join(dataDir, "sessions", mathSessionId, "0.jsonl"), mathJsonl);

// Orphaned adapter-queued items for "把表单迁移到 zod v4" -> shows "2 未发送" in sidebar
const zodJsonl = makeRecords(zodSessionId, (emit) => {
  emit({ kind: "request", id: "z-open", direction: "toRuntime", body: { kind: "open", placement: "auto" } });
  emit({ kind: "response", requestId: "z-open", body: { kind: "opened", placement: "isolated" } });
  emit({
    kind: "request",
    id: "z-p1",
    direction: "toRuntime",
    body: { kind: "prompt", input: "将现有表单校验迁移到 zod v4", inputId: "bbbbbbbb-0000-4000-8000-000000000001" },
  });
  emit({ kind: "response", requestId: "z-p1", body: { kind: "accepted" } });
  emit({ kind: "frame", body: { type: "command_lifecycle", native: null, events: [{ kind: "input_queued", inputId: "bbbbbbbb-0000-4000-8000-000000000001" }] } });
  emit({ kind: "frame", body: { type: "command_lifecycle", native: null, events: [{ kind: "turn_active", inputId: "bbbbbbbb-0000-4000-8000-000000000001" }] } });
  emit({
    kind: "frame",
    body: {
      type: "user",
      native: null,
      events: [
        {
          kind: "user_message",
          input: "将现有表单校验迁移到 zod v4",
          inputId: "bbbbbbbb-0000-4000-8000-000000000001",
          nativeMessageId: "bbbbbbbb-0000-4000-8000-000000000001",
          evidence: "acknowledged",
        },
      ],
    },
  });
  // Two adapter-queued items left behind when process stopped -> "2 未发送"
  emit({
    kind: "request",
    id: "z-q1",
    direction: "toRuntime",
    body: { kind: "queue", input: "补充单元测试", inputId: "bbbbbbbb-0000-4000-8000-000000000002" },
  });
  emit({ kind: "response", requestId: "z-q1", body: { kind: "accepted", queued: "adapter" } });
  emit({
    kind: "request",
    id: "z-q2",
    direction: "toRuntime",
    body: { kind: "queue", input: "更新表单错误文案", inputId: "bbbbbbbb-0000-4000-8000-000000000003" },
  });
  emit({ kind: "response", requestId: "z-q2", body: { kind: "accepted", queued: "adapter" } });
});
mkdirSync(join(dataDir, "sessions", zodSessionId), { recursive: true });
writeFileSync(join(dataDir, "sessions", zodSessionId, "0.jsonl"), zodJsonl);

// Seed minimal journals for the remaining sessions so peeking never fails
for (const sid of [perfSessionId, nextSessionId, ordersSessionId, redisSessionId, openApiSessionId]) {
  mkdirSync(join(dataDir, "sessions", sid), { recursive: true });
  writeFileSync(
    join(dataDir, "sessions", sid, "0.jsonl"),
    makeRecords(sid, (emit) => {
      emit({ kind: "request", id: `${sid}-p`, direction: "toRuntime", body: { kind: "prompt", input: "init", inputId: sid } });
      emit({ kind: "response", requestId: `${sid}-p`, body: { kind: "accepted" } });
      emit({ kind: "frame", body: { type: "result", native: {}, events: [{ kind: "turn_ended", outcome: { kind: "completed" }, inputId: sid }] } });
    }),
  );
}

try {
  const proc = Bun.spawnSync(
    [
      "xvfb-run",
      "-a",
      "-s",
      "-screen 0 1600x1000x24",
      "dbus-run-session",
      "--",
      "nsh",
      "test",
      "scripts/screenshots.test.tsx",
      "--target",
      "linux",
    ],
    {
      cwd: desktopDir,
      env: {
        ...process.env,
        GTK_A11Y: "none",
        NO_AT_BRIDGE: "1",
        ANGEL_CAPTURE_UI: "1",
        ANGEL_DATA_DIR: dataDir,
        ANGEL_E2E_CWD: webAppDir,
        ANGEL_E2E_SHOTS: outDir,
        ANGEL_SERVER_ARGS: "--scripted-runtime",
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const stdout = proc.stdout.toString();
  const stderr = proc.stderr.toString();
  console.log(stdout);
  if (stderr) console.error(stderr);
  if (proc.exitCode !== 0) {
    throw new Error(`nsh test --target linux exited with ${proc.exitCode}`);
  }

  // Detect image dimensions & scale factor to crop high-res closeups
  const parsePngSize = (file: string) => {
    const id = Bun.spawnSync(["magick", "identify", "-format", "%w %h", file], { stdout: "pipe" });
    const [w, h] = id.stdout.toString().trim().split(/\s+/).map(Number);
    return { w: w || 1440, h: h || 900 };
  };

  // Crop closeups from exact 1440x900 main column geometry (sidebar=252, main=1188, centered max-w-720 -> x=486..1206)
  const desktopLight = join(outDir, "desktop-light.png");
  const { w: cw, h: ch } = parsePngSize(desktopLight);
  const csx = cw / 1440;
  const csy = ch / 900;
  Bun.spawnSync([
    "magick",
    desktopLight,
    "-crop",
    `${Math.round(768 * csx)}x${Math.round(698 * csy)}+${Math.round(462 * csx)}+${Math.round(54 * csy)}`,
    "+repage",
    join(outDir, "cards-closeup.png"),
  ]);

  const thinkingRaw = join(outDir, "thinking-raw.png");
  const { w: tw, h: th } = parsePngSize(thinkingRaw);
  const tsx = tw / 1440;
  const tsy = th / 900;
  Bun.spawnSync([
    "magick",
    thinkingRaw,
    "-crop",
    `${Math.round(768 * tsx)}x${Math.round(420 * tsy)}+${Math.round(462 * tsx)}+${Math.round(54 * tsy)}`,
    "+repage",
    join(outDir, "thinking-closeup.png"),
  ]);
  rmSync(thinkingRaw, { force: true });

  const queueRaw = join(outDir, "queue-raw.png");
  const { w: qw, h: qh } = parsePngSize(queueRaw);
  const qsx = qw / 1440;
  const qsy = qh / 900;
  Bun.spawnSync([
    "magick",
    queueRaw,
    "-crop",
    `${Math.round(768 * qsx)}x${Math.round(296 * qsy)}+${Math.round(462 * qsx)}+${Math.round(602 * qsy)}`,
    "+repage",
    join(outDir, "queue-closeup.png"),
  ]);
  rmSync(queueRaw, { force: true });

  console.log("Screenshots saved to:", outDir);
} finally {
  rmSync(work, { recursive: true, force: true });
}
