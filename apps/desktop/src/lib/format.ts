/**
 * Formatting helpers for Chinese UI copy, compact paths, token counters, and runtime/model names.
 */
import type { ListModelsResult, RunningPhase } from "@botiverse/oar/browser";
import type { RuntimeSummary } from "../store";

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

export function formatRelativeZh(ms: number, now = Date.now()): string {
  const diff = Math.max(0, now - ms);
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟`;
  const target = new Date(ms);
  const current = new Date(now);
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const startNow = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
  const dayDiff = Math.round((startNow - startTarget) / 86_400_000);
  if (dayDiff === 0) return `${Math.max(1, Math.floor(diff / 3_600_000))} 小时`;
  if (dayDiff === 1) return "昨天";
  if (dayDiff >= 2 && dayDiff <= 6) return WEEKDAYS_ZH[target.getDay()] ?? "本周";
  return `${target.getMonth() + 1}/${target.getDate()}`;
}

export function shortenPath(fullPath: string): string {
  if (!fullPath) return "";
  let p = fullPath
    .replace(/^\/home\/[^/]+/, "~")
    .replace(/^\/Users\/[^/]+/, "~")
    .replace(/^\/tmp\/angel-[^/]+\/home/, "~");
  if (p.length > 36) {
    const parts = p.split("/").filter(Boolean);
    if (parts.length >= 3) {
      const prefix = p.startsWith("~") ? "~/…" : "…";
      p = `${prefix}/${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
    }
  }
  return p;
}

export function projectNameOf(fullPath: string): string {
  if (!fullPath) return "未选择项目";
  if (fullPath === "/") return "/";
  const parts = fullPath.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? fullPath;
}

export function basenameOf(fullPath: string): string {
  if (!fullPath) return "";
  const parts = fullPath.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? fullPath;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return Number.isInteger(m) || m >= 10 ? `${Math.round(m)}M` : `${m.toFixed(1)}M`;
  }
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return `${n}`;
}

export function phaseLabelZh(phase: RunningPhase): string {
  if (typeof phase !== "string") {
    return "运行中";
  }
  switch (phase) {
    case "thinking":
      return "思考中";
    case "compacting":
      return "压缩中";
    default:
      return "运行中";
  }
}

const FALLBACK_RUNTIME_NAMES: Record<string, string> = {
  claude: "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  kimi: "Kimi Code",
  gemini: "Gemini",
  scripted: "Scripted",
};

export function runtimeDisplayName(id: string, runtimes: readonly RuntimeSummary[]): string {
  const found = runtimes.find((r) => r.id === id);
  if (found) return found.brand.name;
  return FALLBACK_RUNTIME_NAMES[id] ?? id;
}

export function modelDisplayName(
  runtimeId: string,
  modelId: string | null | undefined,
  modelsByRuntime: Record<string, ListModelsResult>,
): string | null {
  if (!modelId) return null;
  if (runtimeId === "claude") {
    if (modelId === "sonnet") return "Sonnet";
    if (modelId === "opus") return "Opus";
    if (modelId === "haiku") return "Haiku";
  }
  const list = modelsByRuntime[runtimeId];
  if (list?.kind === "ok") {
    const match = list.models.find((m) => m.id === modelId);
    if (match) return match.displayName ?? match.id;
  }
  return modelId;
}
