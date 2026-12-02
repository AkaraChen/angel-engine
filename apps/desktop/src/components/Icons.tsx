/**
 * Shared vector icons, runtime brand badges, and animated status dots
 * matching the reference UI specification.
 */
import { Image, Text, token, View, type Tokens } from "nsh";
import checkIcon from "../assets/icons/check.svg";
import chevRightIcon from "../assets/icons/chev-right.svg";
import chevIcon from "../assets/icons/chev.svg";
import clipIcon from "../assets/icons/clip.svg";
import editIcon from "../assets/icons/edit.svg";
import eyeIcon from "../assets/icons/eye.svg";
import fileIcon from "../assets/icons/file.svg";
import folderIcon from "../assets/icons/folder.svg";
import gearIcon from "../assets/icons/gear.svg";
import menuIcon from "../assets/icons/menu.svg";
import moonIcon from "../assets/icons/moon.svg";
import plusIcon from "../assets/icons/plus.svg";
import searchIcon from "../assets/icons/search.svg";
import sparkIcon from "../assets/icons/spark.svg";
import sunIcon from "../assets/icons/sun.svg";
import termIcon from "../assets/icons/term.svg";
import upIcon from "../assets/icons/up.svg";
import xIcon from "../assets/icons/x.svg";

const ICONS = {
  plus: plusIcon,
  search: searchIcon,
  gear: gearIcon,
  edit: editIcon,
  term: termIcon,
  file: fileIcon,
  eye: eyeIcon,
  chev: chevIcon,
  "chev-right": chevRightIcon,
  spark: sparkIcon,
  clip: clipIcon,
  up: upIcon,
  folder: folderIcon,
  sun: sunIcon,
  moon: moonIcon,
  menu: menuIcon,
  x: xIcon,
  check: checkIcon,
} as const;

export type IconName = keyof typeof ICONS;

type ColorToken = keyof Tokens;

export function Icon(props: { name: IconName; size?: number; color?: ColorToken; rawColor?: string; rotateDeg?: number }) {
  const size = () => props.size ?? 16;
  const tintColor = () => props.rawColor ?? token(props.color ?? "ink-2") as string;
  return (
    <Image
      src={ICONS[props.name]}
      style={{
        width: size(),
        height: size(),
        tintColor: tintColor(),
        ...(props.rotateDeg ? { transform: [{ rotate: `${props.rotateDeg}deg` }] } : {}),
      }}
    />
  );
}

const RUNTIME_BADGE: Record<string, { label: string; bgClass: string; borderClass?: string }> = {
  claude: { label: "C", bgClass: "bg-claude-brand" },
  codex: { label: "X", bgClass: "bg-codex-brand", borderClass: "dark:border dark:border-white/20" },
  opencode: { label: "O", bgClass: "bg-opencode-brand" },
  kimi: { label: "K", bgClass: "bg-kimi-brand" },
  gemini: { label: "G", bgClass: "bg-gemini-brand" },
  scripted: { label: "S", bgClass: "bg-accent" },
};

export function RuntimeBadge(props: { runtimeId: string; size?: "sm" | "lg" }) {
  const spec = () =>
    RUNTIME_BADGE[props.runtimeId] ?? {
      label: (props.runtimeId.trim()[0] ?? "A").toUpperCase(),
      bgClass: "bg-ink-2",
    };
  const isLg = () => props.size === "lg";
  return (
    <View
      class={`${isLg() ? "w-8 h-8 rounded-[8px]" : "w-4 h-4 rounded-[4.5px]"} shrink-0 items-center justify-center ${spec().bgClass} ${spec().borderClass ?? ""}`}
    >
      <Text class={`${isLg() ? "text-[15px]" : "text-[9.5px]"} font-bold text-white leading-none`}>
        {spec().label}
      </Text>
    </View>
  );
}

export function LoaderDots(props: { size?: "sm" | "md" }) {
  const small = () => props.size === "sm";
  const dotCls = () => (small() ? "w-[3px] h-[3px]" : "w-[4px] h-[4px]");
  const gapCls = () => (small() ? "gap-[1px]" : "gap-[2px]");
  const delays: readonly (readonly `${number}s`[])[] = [
    ["0s", "0.2s", "0.4s"],
    ["0.2s", "0.6s", "0.4s"],
  ];
  return (
    <View class={gapCls()}>
      {delays.map((row) => (
        <View class={`flex-row ${gapCls()}`}>
          {row.map((delay) => (
            <View
              class={`${dotCls()} rounded-[1px] bg-accent animate-pulse`}
              style={{ animationDelay: delay, animationDuration: "1.2s" }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
