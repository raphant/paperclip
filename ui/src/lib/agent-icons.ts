import {
  Atom,
  Bot,
  Brain,
  Bug,
  CircuitBoard,
  Code,
  Cog,
  Cpu,
  Crown,
  Database,
  Eye,
  FileCode,
  Fingerprint,
  Flame,
  Gem,
  GitBranch,
  Globe,
  Hammer,
  Heart,
  Hexagon,
  Lightbulb,
  Lock,
  Mail,
  MessageSquare,
  Microscope,
  Package,
  Pentagon,
  Puzzle,
  Radar,
  Rocket,
  Search,
  Shield,
  Sparkles,
  Star,
  Swords,
  Target,
  Telescope,
  Terminal,
  Wand2,
  Wrench,
  Zap,
} from "lucide-react";
import { createElement, type ComponentType, type CSSProperties } from "react";
import { AGENT_ICON_NAMES, type AgentIconName } from "@paperclipai/shared";
import { cn } from "./utils";

/*
 * Agent icons: 41 Lucide icons, plus the 16 SE Labs role drawings (set A, Objects) from agent-icons/objects/.
 * A role icon is one SVG used as a CSS mask over a background color, so it takes `currentColor` like a Lucide
 * icon does, or the agent's palette color in AgentAvatar. Each data URL is its own document, so the `<mask>` ids
 * inside six of the files cannot clash. Used by AgentIcon, AgentIconPicker, AgentAvatar, and mention chips.
 */

const ROLE_SVGS = Object.fromEntries(
  Object.entries(import.meta.glob<string>("./agent-icons/objects/*.svg", { query: "?raw", import: "default", eager: true }))
    .map(([path, svg]) => [path.slice(path.lastIndexOf("/") + 1, -".svg".length), svg]),
) as Record<string, string>;

/** The `data:image/svg+xml,…` URL of a role icon, or null for a Lucide icon or an unknown name. */
export function agentIconMaskUrl(name: string | null | undefined): string | null {
  const svg = name ? ROLE_SVGS[name] : undefined;
  return svg ? `data:image/svg+xml,${encodeURIComponent(svg)}` : null;
}

/** A role icon as a masked span. `color` defaults to the text color. */
export function ObjectIcon({ name, className, color, style }: { name: string; className?: string; color?: string; style?: CSSProperties }) {
  const url = agentIconMaskUrl(name);
  const mask = url ? `url("${url}")` : undefined;
  return createElement("span", {
    "aria-hidden": true,
    "data-agent-icon": name,
    className: cn("inline-block shrink-0", className),
    style: {
      backgroundColor: color ?? "currentColor",
      maskImage: mask, WebkitMaskImage: mask,
      maskSize: "contain", WebkitMaskSize: "contain",
      maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat",
      maskPosition: "center", WebkitMaskPosition: "center",
      ...style,
    },
  });
}

const role = (name: string): ComponentType<{ className?: string }> => {
  const Icon = ({ className }: { className?: string }) => createElement(ObjectIcon, { name, className });
  Icon.displayName = `ObjectIcon(${name})`;
  return Icon;
};

export const AGENT_ICONS: Record<AgentIconName, ComponentType<{ className?: string }>> = {
  bot: Bot,
  cpu: Cpu,
  brain: Brain,
  zap: Zap,
  rocket: Rocket,
  code: Code,
  terminal: Terminal,
  shield: Shield,
  eye: Eye,
  search: Search,
  wrench: Wrench,
  hammer: Hammer,
  lightbulb: Lightbulb,
  sparkles: Sparkles,
  star: Star,
  heart: Heart,
  flame: Flame,
  bug: Bug,
  cog: Cog,
  database: Database,
  globe: Globe,
  lock: Lock,
  mail: Mail,
  "message-square": MessageSquare,
  "file-code": FileCode,
  "git-branch": GitBranch,
  package: Package,
  puzzle: Puzzle,
  target: Target,
  wand: Wand2,
  atom: Atom,
  "circuit-board": CircuitBoard,
  radar: Radar,
  swords: Swords,
  telescope: Telescope,
  microscope: Microscope,
  crown: Crown,
  gem: Gem,
  hexagon: Hexagon,
  pentagon: Pentagon,
  fingerprint: Fingerprint,
  "tech-lead": role("tech-lead"),
  planner: role("planner"),
  "plan-reviewer": role("plan-reviewer"),
  "test-planner": role("test-planner"),
  simplifier: role("simplifier"),
  designer: role("designer"),
  researcher: role("researcher"),
  "price-generation-researcher": role("price-generation-researcher"),
  "market-move-researcher": role("market-move-researcher"),
  "environment-researcher": role("environment-researcher"),
  engineer: role("engineer"),
  "runtime-tester": role("runtime-tester"),
  "code-reviewer": role("code-reviewer"),
  representative: role("representative"),
  "learning-agent": role("learning-agent"),
  "reflection-coach": role("reflection-coach"),
};

const DEFAULT_ICON: AgentIconName = "bot";

export function getAgentIcon(iconName: string | null | undefined): ComponentType<{ className?: string }> {
  if (iconName && AGENT_ICON_NAMES.includes(iconName as AgentIconName)) {
    return AGENT_ICONS[iconName as AgentIconName];
  }
  return AGENT_ICONS[DEFAULT_ICON];
}
