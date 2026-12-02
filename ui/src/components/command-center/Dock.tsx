import type { CcAgent, NeedRow, StuckRow } from "./model";
import { hhmm, minsText, needKey, spanText, stuckKey } from "./model";

/*
 * The left column of the Command center (Overview and Tasks): "Needs you" rows, oldest first, then
 * "Stuck or failed" rows. A tap on any row opens the Close-up of its task (`needKey`, `stuckKey`: the row itself
 * when it has no task); "Retry" and "Look" are labels,
 * the Retry button is in the Close-up. On a phone (CSS) only the first need shows until `all`: "+N more" under it
 * (or the header's needs and failed buttons) opens every row in place, "Show less" closes them. The desktop
 * always shows every row and never shows that button. Used by CommandCenterView, which owns `all`.
 */
export function Dock({ needs, stuck, agents, now, openTaskId, identifierOf, onOpen, all, onAll }: {
  needs: NeedRow[];
  stuck: StuckRow[];
  agents: Map<string, CcAgent>;
  now: number;
  openTaskId: string | null;
  identifierOf: (taskId: string | null) => string;
  onOpen: (taskId: string) => void;
  all: boolean;
  onAll: () => void;
}) {
  const name = (id: string | null) => (id ? agents.get(id)?.name ?? "An agent" : "An agent");
  const holds = (n: NeedRow) =>
    `Holds ${n.holds.map(name).join(", ") || "no agent"}${n.blockedIds.length ? `, ${n.blockedIds.length} blocked task${n.blockedIds.length === 1 ? "" : "s"}` : ""}.`;
  const open = (id: string) => () => onOpen(id);
  const hidden = Math.max(needs.length - 1, 0) + stuck.length;
  return (
    <aside className={`cc-dock ${all ? "all" : ""}`} data-testid="cc-dock">
      <div className="cc-lbl">Needs you{needs.length ? ` · ${needs.length}` : ""}</div>
      {needs.length ? needs.map((n) => (
        <button key={n.item.id} className={`cc-compact ${needKey(n) === openTaskId ? "on" : ""}`} data-testid="cc-need-row" onClick={open(needKey(n))}>
          <span className="k"><span className="cc-dot ping" />{n.kicker}</span>
          <span className="w">{spanText(now - Date.parse(n.askedAt))}</span>
          <span className="q">{n.question}</span>
          <span className="hl">{identifierOf(n.issueId)} · {holds(n)}</span>
        </button>
      )) : <div className="cc-clear">Nothing needs you.</div>}
      {stuck.length > 0 && <div className="cc-lbl" style={{ marginTop: 8 }}>Stuck or failed · {stuck.length}</div>}
      {stuck.map((s) => s.kind === "fail" ? (
        <button key={s.id} className={`cc-stuck ${stuckKey(s) === openTaskId ? "on" : ""}`} data-testid="cc-stuck-row" onClick={open(stuckKey(s))}>
          <b>Run failed {hhmm(s.at)}</b><span>{name(s.agentId)} · {identifierOf(s.issueId)} · {s.text}</span><em>Retry</em>
        </button>
      ) : (
        <button key={s.id} className={`cc-stuck ${stuckKey(s) === openTaskId ? "on" : ""}`} data-testid="cc-stuck-row" onClick={open(stuckKey(s))}>
          <b>Quiet for {minsText(now - s.since)}</b><span>{name(s.agentId)} · {identifierOf(s.issueId)}</span><em>Look</em>
        </button>
      ))}
      {hidden > 0 && (
        <button className="cc-dockmore" data-testid="cc-dock-more" aria-expanded={all} onClick={onAll}>
          {all ? "Show less" : `+${hidden} more`}
        </button>
      )}
    </aside>
  );
}
