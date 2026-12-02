import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { appearanceForPalette } from "@paperclipai/shared";
import { AgentAvatar } from "./AgentAvatar";

const appearance = appearanceForPalette("lime-lagoon");

describe("AgentAvatar icon", () => {
  it("draws a role icon in the agent's palette color", () => {
    const html = renderToStaticMarkup(<AgentAvatar appearance={appearance} icon="engineer" size={32} />);
    expect(html).toContain('data-agent-role-icon="engineer"');
    expect(html).toContain("var(--agent-cap-v1-lime-lagoon-b)");
    expect(html).not.toContain("<img");
  });

  it("is grey when muted", () => {
    const html = renderToStaticMarkup(<AgentAvatar appearance={appearance} icon="engineer" muted />);
    expect(html).toContain("text-muted-foreground");
    expect(html).not.toContain("color-mix");
  });

  it("keeps the face without an icon, or with a Lucide icon", () => {
    for (const icon of [undefined, null, "bot", "made-up"]) {
      const html = renderToStaticMarkup(<AgentAvatar appearance={appearance} icon={icon} />);
      expect(html, String(icon)).toContain("<img");
      expect(html).not.toContain("data-agent-role-icon");
    }
  });
});
