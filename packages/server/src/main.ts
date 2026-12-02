/**
 * The sidecar's entry: `angel-server --data-dir <dir> [--scripted-runtime]`.
 * stdin/stdout carry the JSONL tRPC protocol and nothing else; logs go to stderr.
 * The process ends when stdin closes (the app exited), disposing every runtime session.
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { AppServices } from "./app-services.ts";
import { appRouter } from "./router.ts";
import { createRegistry } from "./runtimes.ts";
import { serveStdio } from "./stdio-server.ts";
import { LineSplitter } from "./wire.ts";

// stdout is the protocol channel: nothing else may write to it.
const toStderr = (...args: unknown[]) => process.stderr.write(`${args.map(String).join(" ")}\n`);
console.log = toStderr;
console.info = toStderr;
console.debug = toStderr;

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const dataDirArg = arg("--data-dir") ?? process.env.ANGEL_DATA_DIR;
if (!dataDirArg) {
  process.stderr.write("usage: angel-server --data-dir <dir> [--scripted-runtime]\n");
  process.exit(2);
}
const dataDir = resolve(dataDirArg);
mkdirSync(dataDir, { recursive: true });

const log = (message: string) => process.stderr.write(`[angel-server] ${message}\n`);
const services = new AppServices({
  dataDir,
  registry: createRegistry({ scripted: process.argv.includes("--scripted-runtime") }),
  log,
});

async function* stdinLines(): AsyncGenerator<string> {
  const splitter = new LineSplitter();
  const decoder = new TextDecoder();
  for await (const chunk of Bun.stdin.stream()) {
    yield* splitter.push(decoder.decode(chunk, { stream: true }));
  }
  const rest = splitter.push(`${decoder.decode()}\n`);
  yield* rest;
}

let shuttingDown = false;
async function shutdown(code: number) {
  if (shuttingDown) return;
  shuttingDown = true;
  await services.dispose().catch((error) => log(`dispose failed: ${String(error)}`));
  process.exit(code);
}
process.on("SIGTERM", () => void shutdown(0));
process.on("SIGINT", () => void shutdown(0));

log(`pid ${process.pid}, data ${dataDir}`);
await serveStdio({
  router: appRouter,
  ctx: services,
  lines: stdinLines(),
  write: (line) => {
    process.stdout.write(line);
  },
  onInvalidLine: (line) => log(`ignored an invalid line: ${line.slice(0, 200)}`),
});
log("stdin closed");
await shutdown(0);
