/**
 * Stream-level UI grouping (merging consecutive read_file tool calls into a single chip)
 * and lightweight inline markdown span parsing (`code` and **bold**).
 */
import type { ViewPart, ViewTurn } from "@botiverse/oar/browser";
import { toolCard, type ToolCard, type ToolPart } from "@angel-engine/view";

export type StreamSegment =
  | { readonly kind: "part"; readonly index: number; readonly part: ViewPart }
  | {
      readonly kind: "read_group";
      readonly index: number;
      readonly parts: readonly ToolPart[];
      readonly cards: readonly ToolCard[];
    };

export function groupSectionParts(runtime: string, parts: readonly ViewPart[]): StreamSegment[] {
  const segments: StreamSegment[] = [];
  let i = 0;
  while (i < parts.length) {
    const part = parts[i]!;
    if (part.kind === "tool") {
      const card = toolCard(runtime, part);
      if (card.kind === "read_file") {
        const groupedParts: ToolPart[] = [part];
        const groupedCards: ToolCard[] = [card];
        const start = i;
        let j = i + 1;
        while (j < parts.length) {
          const next = parts[j]!;
          if (next.kind !== "tool") break;
          const nextCard = toolCard(runtime, next);
          if (nextCard.kind !== "read_file") break;
          groupedParts.push(next);
          groupedCards.push(nextCard);
          j++;
        }
        segments.push({ kind: "read_group", index: start, parts: groupedParts, cards: groupedCards });
        i = j;
        continue;
      }
    }
    segments.push({ kind: "part", index: i, part });
    i++;
  }
  return segments;
}

export function countTurnTools(turn: ViewTurn): number {
  let count = 0;
  for (const section of turn.sections) {
    for (const part of section.parts) {
      if (part.kind === "tool") count++;
    }
  }
  return count;
}

export type InlineSpan =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "code"; readonly text: string }
  | { readonly kind: "bold"; readonly text: string };

export function parseInlineMarkdown(text: string): InlineSpan[] {
  const spans: InlineSpan[] = [];
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      spans.push({ kind: "text", text: text.slice(last, match.index) });
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      spans.push({ kind: "code", text: token.slice(1, -1) });
    } else if (token.startsWith("**") && token.endsWith("**")) {
      spans.push({ kind: "bold", text: token.slice(2, -2) });
    } else {
      spans.push({ kind: "text", text: token });
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) {
    spans.push({ kind: "text", text: text.slice(last) });
  }
  return spans.length > 0 ? spans : [{ kind: "text", text }];
}
