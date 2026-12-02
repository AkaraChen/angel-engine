import { describe, expect, test } from "bun:test";
import { callTRPCProcedure, TRPCError } from "@trpc/server";
import { appRouter } from "../src/router.ts";
import { absolutePath, sessionCreateInput, sessionInput, settingSetInput, withdrawInput } from "../src/schemas.ts";
import type { Services } from "../src/services.ts";

const UUID = "3b241101-e2bb-4255-8caf-4136c566a962";

describe("zod inputs", () => {
  test("absolute paths only", () => {
    expect(absolutePath.safeParse("/tmp/a.png").success).toBe(true);
    expect(absolutePath.safeParse("C:\\Users\\a.png").success).toBe(true);
    expect(absolutePath.safeParse("a.png").success).toBe(false);
    expect(absolutePath.safeParse("./a.png").success).toBe(false);
    expect(absolutePath.safeParse("").success).toBe(false);
  });

  test("session.create", () => {
    expect(sessionCreateInput.safeParse({ runtime: "claude", cwd: "/w" }).success).toBe(true);
    expect(sessionCreateInput.safeParse({ runtime: "claude", cwd: "/w", model: "opus" }).success).toBe(true);
    expect(sessionCreateInput.safeParse({ runtime: "", cwd: "/w" }).success).toBe(false);
    expect(sessionCreateInput.safeParse({ runtime: "claude", cwd: "w" }).success).toBe(false);
    expect(sessionCreateInput.safeParse({ cwd: "/w" }).success).toBe(false);
  });

  test("session inputs: images are absolute paths, never bytes; inputId a UUID", () => {
    expect(sessionInput.safeParse({ sessionId: "s", text: "hi" }).success).toBe(true);
    expect(sessionInput.safeParse({ sessionId: "s", text: "hi", images: ["/a.png"], inputId: UUID }).success).toBe(true);
    expect(sessionInput.safeParse({ sessionId: "s", text: "hi", images: ["iVBORw0KGgo="] }).success).toBe(false);
    expect(sessionInput.safeParse({ sessionId: "s", text: "hi", images: [{ data: "…" }] }).success).toBe(false);
    expect(sessionInput.safeParse({ sessionId: "s", text: "hi", inputId: "not-a-uuid" }).success).toBe(false);
    expect(sessionInput.safeParse({ sessionId: "s" }).success).toBe(false);
    expect(withdrawInput.safeParse({ sessionId: "s", inputId: UUID }).success).toBe(true);
    expect(withdrawInput.safeParse({ sessionId: "s", inputId: "x" }).success).toBe(false);
  });

  test("settings take JSON values", () => {
    expect(settingSetInput.safeParse({ key: "lastRuntime", value: { id: "claude", n: [1, null, true] } }).success).toBe(true);
    expect(settingSetInput.safeParse({ key: "", value: 1 }).success).toBe(false);
  });

  test("the router validates before it calls a service", async () => {
    const calls: string[] = [];
    const services = {
      dataDir: "/d",
      sessions: {
        prompt: async () => {
          calls.push("prompt");
          throw new Error("unreachable in this test");
        },
      },
    } as unknown as Services;
    const call = (path: string, input: unknown) =>
      callTRPCProcedure({ router: appRouter, path, type: "mutation", getRawInput: async () => input, ctx: services, signal: undefined, batchIndex: 0 });
    const error = await call("session.prompt", { sessionId: "s", text: "x", images: ["relative.png"] }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("BAD_REQUEST");
    expect(calls).toEqual([]);
  });
});
