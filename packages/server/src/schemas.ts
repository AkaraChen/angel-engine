/**
 * zod inputs of every procedure: the type the client sees and the runtime
 * validation are the same definition.
 */
import { z } from "zod";

const nonEmpty = z.string().min(1);

/** An absolute file path (POSIX `/…` or Windows `C:\…`). Images travel as paths, never as base64. */
export const absolutePath = z
  .string()
  .min(1)
  .refine((value) => value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value), { message: "must be an absolute path" });

export const handshakeInput = z.object({ protocol: nonEmpty });

export const runtimeInput = z.object({ runtime: nonEmpty });

export const projectOpenInput = z.object({ path: absolutePath });

export const sessionListInput = z.object({ projectId: nonEmpty.optional() }).optional();

export const sessionCreateInput = z.object({
  runtime: nonEmpty,
  cwd: absolutePath,
  model: nonEmpty.optional(),
});

export const sessionResumeInput = z.object({
  sessionId: nonEmpty,
  model: nonEmpty.optional(),
});

export const sessionRef = z.object({ sessionId: nonEmpty });

export const sessionInput = z.object({
  sessionId: nonEmpty,
  text: z.string(),
  /** Absolute paths of images; the server copies each into `attachments/<sha256>.<ext>` first. */
  images: z.array(absolutePath).max(16).optional(),
  /** oar requires a UUID. */
  inputId: z.uuid().optional(),
});

/** `session.deliver`: oar picks prompt, steer or queue from the session's status (`Session.deliver`). */
export const deliverInput = sessionInput.extend({
  when: z.enum(["now", "after_turn", "when_idle"]).optional(),
});

/** `null`: the runtime's own default model. */
export const setModelInput = z.object({ sessionId: nonEmpty, model: nonEmpty.nullable() });

export const sessionSearchInput = z.object({
  query: z.string().max(200),
  limit: z.number().int().min(1).max(100).optional(),
});

export const withdrawInput = z.object({ sessionId: nonEmpty, inputId: z.uuid() });

export const settingKey = z.object({ key: z.string().min(1).max(128) });

export const settingSetInput = z.object({ key: z.string().min(1).max(128), value: z.json() });

export type SessionCreateInput = z.infer<typeof sessionCreateInput>;
export type SessionInput = z.infer<typeof sessionInput>;
export type DeliverInput = z.infer<typeof deliverInput>;
