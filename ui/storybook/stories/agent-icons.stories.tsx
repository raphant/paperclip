import type { CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { appearanceForPalette, type AgentPaletteId } from "@paperclipai/shared";
import { AgentAvatar } from "../../src/components/AgentAvatar";
import { mentionChipInlineStyle, parseMentionChipHref } from "../../src/lib/mention-chips";
import "../../src/components/command-center/command-center.css";

/*
 * The 16 SE Labs role icons (set A, Objects, picked by Raphant), each in four agent colors and grey (an agent
 * that is not on the map), at the sizes the app uses: the map token (32 px avatar in its disc), a task row
 * (20 px), a task row's seat (26 px in the real `.cc-seat` ring), the hand-off banner (16 px), and a mention chip
 * (drawn in the text color, as every agent chip is). Tokens and seats use the real `.cc-tok` and `.cc-seat` classes,
 * so an icon pushed off center there shows here. The last row is an agent with no role icon: its face fills the ring.
 * "Light" is the same page in the light theme.
 */

const ROLES = [
  "tech-lead", "planner", "plan-reviewer", "test-planner", "simplifier", "designer", "researcher",
  "price-generation-researcher", "market-move-researcher", "environment-researcher", "engineer",
  "runtime-tester", "code-reviewer", "representative", "learning-agent", "reflection-coach",
] as const;
const PALETTES: AgentPaletteId[] = ["golden-hour", "arctic-blue", "flamingo-jade", "violet-ember"];
const label = (role: string) => role.split("-").map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ");

function Token({ role, palette, muted }: { role: string | null; palette: AgentPaletteId; muted?: boolean }) {
  const ring = muted ? "#52525b" : `var(--agent-cap-v1-${palette}-b)`;
  return (
    <span className="cc-tok" style={{ ["--r" as string]: ring, ["--ts" as string]: "32px", justifySelf: "start" } as CSSProperties}>
      <AgentAvatar appearance={appearanceForPalette(palette)} icon={role} name={role ? label(role) : "Face"} size={32} muted={muted} />
    </span>
  );
}

/** The seat a task row draws at its left, inside the real `.cc-seat` ring (positioned in a 40 px box like the row's gutter). */
function Seat({ role, palette }: { role: string | null; palette: AgentPaletteId }) {
  return (
    <span style={{ position: "relative", display: "block", width: 46, height: 36 }}>
      <span className="cc-seat here" style={{ ["--r" as string]: `var(--agent-cap-v1-${palette}-b)` } as CSSProperties}>
        <AgentAvatar appearance={appearanceForPalette(palette)} icon={role} size={32} />
      </span>
    </span>
  );
}

function Chip({ role }: { role: string }) {
  const mention = parseMentionChipHref(`agent://lab-${role}?i=${role}`)!;
  return (
    <a className="paperclip-mention-chip paperclip-mention-chip--agent" data-mention-kind="agent" href="#" style={mentionChipInlineStyle(mention)}>
      {label(role)}
    </a>
  );
}

function Sheet() {
  return (
    <div className="cc" data-testid="agent-icons" style={{ padding: 16, background: "var(--background)", color: "var(--foreground)", minHeight: "100vh" }}>
      <div style={{ display: "grid", gridTemplateColumns: "190px repeat(5, 48px) 52px 150px 60px 1fr", alignItems: "center", gap: "10px 12px", fontSize: 12 }}>
        <b>Role</b>{PALETTES.map((p) => <b key={p} style={{ fontSize: 10 }}>{p}</b>)}<b style={{ fontSize: 10 }}>off map</b><b style={{ fontSize: 10 }}>seat</b><b>Task row (20)</b><b>Banner</b><b>Mention chip</b>
        {ROLES.map((role) => (
          <div key={role} data-role={role} style={{ display: "contents" }}>
            <span style={{ fontFamily: "var(--cc-mono)" }}>{role}</span>
            {PALETTES.map((p) => <Token key={p} role={role} palette={p} />)}
            <Token role={role} palette={PALETTES[0]!} muted />
            <Seat role={role} palette={PALETTES[1]!} />
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              {PALETTES.slice(0, 3).map((p) => <AgentAvatar key={p} appearance={appearanceForPalette(p)} icon={role} size={20} />)}
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <AgentAvatar appearance={appearanceForPalette("arctic-blue")} icon={role} size={16} />→
            </span>
            <span><Chip role={role} /></span>
          </div>
        ))}
        <div data-role="face" style={{ display: "contents" }}>
          <span style={{ fontFamily: "var(--cc-mono)" }}>no icon (face)</span>
          {PALETTES.map((p) => <Token key={p} role={null} palette={p} />)}
          <Token role={null} palette={PALETTES[0]!} muted />
          <Seat role={null} palette={PALETTES[1]!} />
        </div>
      </div>
    </div>
  );
}

const meta = { title: "Command center/Agent icons", component: Sheet, parameters: { layout: "fullscreen" } } satisfies Meta<typeof Sheet>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Dark: Story = {};
export const Light: Story = { globals: { theme: "light" } };
