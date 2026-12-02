import { classifyTool, type ToolActionKind, type ViewPart } from "@botiverse/oar/observe";

export type ToolPart = Extract<ViewPart, { kind: "tool" }>;

/** What an edit tool's input says it changed. */
export type EditDiff =
  | { readonly kind: "replace"; readonly path?: string; readonly oldText: string; readonly newText: string }
  | { readonly kind: "patch"; readonly patch: string };

export interface ToolCard {
  /** `classifyTool`'s kind: the card's shape. */
  readonly kind: ToolActionKind;
  readonly tool: string;
  readonly title: string;
  readonly command?: string;
  readonly paths: readonly string[];
  readonly detail?: string;
  readonly output: string;
  readonly exitCode?: number | null;
  readonly result: ToolPart["result"];
  readonly running: boolean;
  /** The edit from the tool's own input, when its input is one we can read; else the UI falls back to the turn's `git diff`. */
  readonly edits: readonly EditDiff[];
}

function parseInput(input: string | undefined): Record<string, unknown> | null {
  if (!input) return null;
  try {
    const value: unknown = JSON.parse(input);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/**
 * The edits an edit tool's input describes. Each runtime names them its own
 * way; these are the shapes seen so far (Claude `Edit`/`MultiEdit`/`Write`,
 * OpenCode `edit`/`write`, Codex `apply_patch`). Anything else gives none.
 */
export function editsOf(input: string | undefined): EditDiff[] {
  if (input?.includes("*** Begin Patch")) return [{ kind: "patch", patch: input }];
  const args = parseInput(input);
  if (!args) return [];
  const path = str(args.file_path) ?? str(args.filePath) ?? str(args.path);
  const at = path ? { path } : {};
  const patch = str(args.patch) ?? str(args.diff);
  if (patch) return [{ kind: "patch", patch }];
  const oldText = str(args.old_string) ?? str(args.oldString);
  const newText = str(args.new_string) ?? str(args.newString);
  if (oldText !== undefined && newText !== undefined) return [{ kind: "replace", ...at, oldText, newText }];
  if (Array.isArray(args.edits)) {
    return args.edits.flatMap((edit): EditDiff[] => {
      if (typeof edit !== "object" || edit === null) return [];
      const e = edit as Record<string, unknown>;
      const before = str(e.old_string) ?? str(e.oldString);
      const after = str(e.new_string) ?? str(e.newString);
      return before !== undefined && after !== undefined ? [{ kind: "replace", ...at, oldText: before, newText: after }] : [];
    });
  }
  const content = str(args.content);
  if (content !== undefined && path) return [{ kind: "replace", path, oldText: "", newText: content }];
  return [];
}

/** The text a tool returned: its `output`, else its text content parts. */
export function toolOutput(part: ToolPart): string {
  if (part.output !== undefined) return part.output;
  return (part.content ?? [])
    .map((c) => (c.type === "text" ? c.text : c.type === "image" ? `[image ${c.mediaType}]` : ""))
    .filter((text) => text.length > 0)
    .join("\n");
}

/** A tool call as a card: `classifyTool` decides command / read / edit / search. */
export function toolCard(runtimeId: string, part: ToolPart): ToolCard {
  const action = classifyTool(runtimeId, part.tool, part.input);
  const paths = action.paths ?? part.fileChanges?.map((change) => change.path) ?? [];
  const title =
    action.kind === "run_command"
      ? (action.description ?? action.command ?? part.tool)
      : action.kind === "read_file" || action.kind === "edit_file"
        ? (paths.join(", ") || action.detail || part.tool)
        : (action.detail ?? action.description ?? part.tool);
  return {
    kind: action.kind,
    tool: part.tool,
    title,
    ...(action.command !== undefined ? { command: action.command } : {}),
    paths,
    ...(action.detail !== undefined ? { detail: action.detail } : {}),
    output: toolOutput(part),
    ...(part.exitCode !== undefined ? { exitCode: part.exitCode } : {}),
    result: part.result,
    running: part.result === "running",
    edits: action.kind === "edit_file" ? editsOf(part.input) : [],
  };
}
