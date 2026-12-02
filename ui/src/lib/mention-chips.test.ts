import { describe, expect, it } from "vitest";
import { AGENT_ICON_NAMES, buildAgentMentionHref } from "@paperclipai/shared";
import { AGENT_ICONS, agentIconMaskUrl } from "./agent-icons";
import { mentionChipInlineStyle, parseMentionChipHref } from "./mention-chips";

const ROLE_NAMES = AGENT_ICON_NAMES.slice(AGENT_ICON_NAMES.indexOf("tech-lead"));
const maskOf = (icon: string | null) => {
  const chip = parseMentionChipHref(buildAgentMentionHref("agent-1", icon));
  const style = chip ? (mentionChipInlineStyle(chip) as Record<string, string> | undefined) : undefined;
  return style?.["--paperclip-mention-icon-mask"] ?? null;
};

describe("agent role icons", () => {
  it("has the 16 role names, each with its own SVG file", () => {
    expect(ROLE_NAMES).toHaveLength(16);
    for (const name of ROLE_NAMES) {
      expect(AGENT_ICONS[name], name).toBeTypeOf("function");
      expect(agentIconMaskUrl(name), name).toMatch(/^data:image\/svg\+xml,/);
    }
  });

  it("gives no mask URL for a Lucide name or an unknown name", () => {
    expect(agentIconMaskUrl("bot")).toBeNull();
    expect(agentIconMaskUrl("made-up")).toBeNull();
    expect(agentIconMaskUrl(null)).toBeNull();
  });
});

describe("mention chip icon mask", () => {
  it("draws a role icon from its SVG file", () => {
    const mask = maskOf("engineer");
    expect(mask).not.toBeNull();
    expect(decodeURIComponent(mask!)).toContain('mask id="cut-objects-engineer"');
  });

  it("still draws a Lucide icon from its icon node", () => {
    const mask = maskOf("bot");
    expect(mask).not.toBeNull();
    expect(decodeURIComponent(mask!)).toContain('stroke="#000"');
  });
});
