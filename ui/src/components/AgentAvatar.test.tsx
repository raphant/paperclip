import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { appearanceForPalette } from "@paperclipai/shared";
import { queryKeys } from "@/lib/queryKeys";
import { AgentAvatar } from "./AgentAvatar";

vi.mock("@/context/CompanyContext", () => ({ useOptionalCompany: () => ({ selectedCompanyId: "company-1" }) }));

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

  it("takes the icon from the agent object", () => {
    expect(renderToStaticMarkup(<AgentAvatar agent={{ id: "a1", appearance, icon: "planner" }} />)).toContain('data-agent-role-icon="planner"');
    expect(renderToStaticMarkup(<AgentAvatar agent={{ id: "a1", appearance, icon: "eye" }} />)).toContain("<img");
  });

  it("looks up an agent with no icon value in the company's cached agents list", () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.agents.list("company-1"), [
      { id: "a1", icon: "tech-lead" },
      { id: "a2", icon: "bot" },
    ]);
    const render = (agent: { id: string }) =>
      renderToStaticMarkup(<QueryClientProvider client={client}><AgentAvatar agent={{ ...agent, appearance }} /></QueryClientProvider>);
    expect(render({ id: "a1" })).toContain('data-agent-role-icon="tech-lead"');
    expect(render({ id: "a2" })).toContain("<img");
    expect(render({ id: "unknown" })).toContain("<img");
  });

  it("does not look up an agent whose object says it has no icon", () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.agents.list("company-1"), [{ id: "a1", icon: "tech-lead" }]);
    const html = renderToStaticMarkup(<QueryClientProvider client={client}><AgentAvatar agent={{ id: "a1", appearance, icon: null }} /></QueryClientProvider>);
    expect(html).toContain("<img");
  });
});
