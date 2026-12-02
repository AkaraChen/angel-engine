import { createRuntimeRegistry, defaultRuntimes, type RuntimeRegistry } from "@botiverse/oar";
import { scriptedRuntime } from "@botiverse/oar/testing";

/**
 * oar's scripted runtime (`@botiverse/oar/testing`): a real oar Session whose
 * model is this script, with no binary, login or provider. Only registered
 * with `--scripted-runtime`, for the contract tests and demos.
 *
 * A prompt containing `[slow]` waits (up to 30s) for an abort after its tool call.
 */
export const scripted = scriptedRuntime({
  id: "scripted",
  model: "script-1",
  turn: async (turn) => {
    turn.think(`reading: ${turn.input}`);
    turn.say(`echo: ${turn.input}`);
    await turn.tool("Bash", JSON.stringify({ command: "echo hi", description: "Say hi" }), () => "hi\n");
    if (turn.input.includes("[slow]")) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 30_000);
        if (turn.signal.aborted) resolve();
        turn.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          resolve();
        });
      });
      if (turn.signal.aborted) return;
    }
    for (const steered of turn.steered) turn.say(` (steered: ${steered})`);
    turn.say(" done.");
  },
});

export function createRegistry(options: { scripted: boolean }): RuntimeRegistry {
  return options.scripted ? createRuntimeRegistry([...defaultRuntimes.list(), scripted]) : defaultRuntimes;
}
