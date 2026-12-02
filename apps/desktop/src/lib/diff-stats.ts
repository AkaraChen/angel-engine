/**
 * Computes added/deleted line counts for edit cards (from tool input or unified git diff).
 */
import type { EditDiff } from "@angel-engine/view";

export interface DiffCounts {
  readonly added: number;
  readonly deleted: number;
}

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const normalized = text.endsWith("\n") ? text.slice(0, -1) : text;
  return normalized.length === 0 ? [""] : normalized.split("\n");
}

function diffReplaceCounts(oldText: string, newText: string): DiffCounts {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }
  const remA = endA - start + 1;
  const remB = endB - start + 1;
  if (remA <= 0) return { added: Math.max(0, remB), deleted: 0 };
  if (remB <= 0) return { added: 0, deleted: Math.max(0, remA) };
  if (remA * remB <= 40_000) {
    const prev = new Uint16Array(remB + 1);
    const curr = new Uint16Array(remB + 1);
    for (let i = 1; i <= remA; i++) {
      for (let j = 1; j <= remB; j++) {
        if (a[start + i - 1] === b[start + j - 1]) {
          curr[j] = (prev[j - 1] ?? 0) + 1;
        } else {
          const up = prev[j] ?? 0;
          const left = curr[j - 1] ?? 0;
          curr[j] = up > left ? up : left;
        }
      }
      prev.set(curr);
      curr.fill(0);
    }
    const lcs = prev[remB] ?? 0;
    return { added: remB - lcs, deleted: remA - lcs };
  }
  return { added: remB, deleted: remA };
}

function diffPatchCounts(patch: string): DiffCounts {
  let added = 0;
  let deleted = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) added++;
    else if (line.startsWith("-") && !line.startsWith("---")) deleted++;
  }
  return { added, deleted };
}

export function diffStats(edits: readonly EditDiff[], fallbackPatch?: string): DiffCounts {
  if (edits.length === 0) {
    return fallbackPatch ? diffPatchCounts(fallbackPatch) : { added: 0, deleted: 0 };
  }
  let added = 0;
  let deleted = 0;
  for (const edit of edits) {
    const counts = edit.kind === "patch" ? diffPatchCounts(edit.patch) : diffReplaceCounts(edit.oldText, edit.newText);
    added += counts.added;
    deleted += counts.deleted;
  }
  return { added, deleted };
}
