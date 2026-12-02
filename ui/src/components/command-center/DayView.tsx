import { AgentAvatar } from "../AgentAvatar";
import { DAY_ACTIVITY_LIMIT, hhmm, minsText, type CcAgent, type DayRow, type SinceCounts } from "./model";

/*
 * The day view ("The day so far", picked mock `map.html` dayView): every row of `dayRows`, newest first,
 * split at the "Since you left" time when there is one. Opened from the header's since line (`?z=day`).
 * A row about a task on the map opens its Close-up. When the activity read hit its row limit, a note says
 * from what time send-backs, asks, and answers may be missing, and those counts say "or more". Used by CommandCenterView.
 */

const DOT: Record<DayRow["kind"], string> = { done: "var(--cc-done-dot)", sentback: "var(--cc-violet)", failed: "var(--cc-red)", answered: "var(--cc-fg)", asked: "var(--cc-amber)" };

function Row({ r, agents, identifierOf, titleOf, onOpen }: {
  r: DayRow; agents: Map<string, CcAgent>; identifierOf: (id: string | null) => string; titleOf: (id: string | null) => string | null; onOpen: ((issueId: string) => void) | null;
}) {
  const agent = r.agentId ? agents.get(r.agentId) : undefined;
  const who = r.by === "you" ? "You" : agent?.name ?? (r.by === "agent" ? "An agent" : "Someone");
  const id = <span className="cc-mono">{identifierOf(r.issueId)}</span>;
  const [text, sub] =
    r.kind === "done" ? [<>{id} done</>, [agent?.name ?? "No agent", titleOf(r.issueId)].filter(Boolean).join(" · ")]
    : r.kind === "sentback" ? [<>{who} sent {id} back</>, "changes requested at review"]
    : r.kind === "failed" ? [<>Run failed on {id}</>, agent?.name ?? "An agent"]
    : r.kind === "answered" ? [<>{who} {r.verb} {id}</>, [r.what, r.waitedMs != null ? `it waited ${minsText(r.waitedMs)}` : r.waitedMs === null ? "asked before today" : null].filter(Boolean).join(" · ")]
    : [<>{who} asked {r.by === "agent" ? "you " : ""}on {id}</>, r.what];
  const body = (
    <>
      <span className="cc-mono t">{hhmm(r.at)}</span>
      <span className="cc-dot" style={{ color: DOT[r.kind] }} />
      <span className="x">{text}<small>{agent && <AgentAvatar agent={agent} appearance={agent.appearance} icon={agent.icon} name={agent.name} size={16} />}<span className="s">{sub}</span></small></span>
    </>
  );
  return r.issueId && onOpen
    ? <button className="cc-dayrow" data-kind={r.kind} onClick={() => onOpen(r.issueId!)}>{body}</button>
    : <div className="cc-dayrow" data-kind={r.kind}>{body}</div>;
}

export function DayView({ rows, counts, activityFailed = false, oldestRead, agents, identifierOf, titleOf, isOnMap, backName, onBack, onOpen }: {
  rows: DayRow[];
  counts: SinceCounts;
  /** True when today's activity could not be read: only tasks done and failed runs show, and the title says so. */
  activityFailed?: boolean;
  /** When the activity read was cut: the time of its oldest row. */
  oldestRead: number | null;
  agents: Map<string, CcAgent>;
  identifierOf: (id: string | null) => string;
  titleOf: (id: string | null) => string | null;
  /** True for a task the map has (open, or done today); only those rows open a Close-up. */
  isOnMap: (id: string) => boolean;
  backName: string;
  onBack: () => void;
  onOpen: (issueId: string) => void;
}) {
  const after = rows.filter((r) => r.at >= counts.from), before = rows.filter((r) => r.at < counts.from);
  const failed = after.filter((r) => r.kind === "failed").length, asked = after.filter((r) => r.kind === "asked").length;
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  const more = counts.cut ? " or more" : "";
  const row = (r: DayRow) => <Row key={r.id} r={r} agents={agents} identifierOf={identifierOf} titleOf={titleOf} onOpen={r.issueId && isOnMap(r.issueId) ? onOpen : null} />;
  return (
    <div className="cc-day" data-testid="cc-day">
      <div className="cc-cubar"><button className="cc-cuback" data-testid="cc-back" onClick={onBack}>‹ {backName}</button></div>
      <div className="cc-dayin">
        <div className="kick">The day so far</div>
        <h2 data-testid="cc-day-title">
          {activityFailed ? <>Today so far: {n(counts.done, "task")} done, {n(failed, "run")} failed.</> : <>{counts.left ? `Since you left at ${hhmm(counts.from)}` : "Today so far"}: {n(counts.done, "task")} done, {n(counts.sentBack, "send-back")}{more}, {n(failed, "run")} failed, {n(asked, "card")} asked{more}.</>}
        </h2>
        {activityFailed && <p className="cc-daycut" data-testid="cc-day-failed">Today's activity could not be read, so send-backs, asks, and answers are left out.</p>}
        <p className="sub">
          {activityFailed ? "From today's tasks and today's runs, counted from midnight." : <>
            From today's tasks, today's runs, and the activity log.{" "}
            {counts.left ? "\"Since you left\" is the last time this page was open on this device." : "This device has no earlier visit today, so it counts from midnight."}
          </>}
        </p>
        {oldestRead !== null && (
          <p className="cc-daycut" data-testid="cc-day-cut">
            The page reads at most {DAY_ACTIVITY_LIMIT} of today's activity rows and got {DAY_ACTIVITY_LIMIT}, the newest: send-backs, asks, and answers before {hhmm(oldestRead)} may be missing.
          </p>
        )}
        {rows.length === 0 && <p className="cc-daynone">Nothing has happened today yet.</p>}
        {counts.left ? (
          <>
            <div className="ph">Since you left</div>
            {after.length ? after.map(row) : <p className="cc-daynone">Nothing since {hhmm(counts.from)}.</p>}
            {before.length > 0 && <><div className="ph">Before {hhmm(counts.from)}</div>{before.map(row)}</>}
          </>
        ) : rows.map(row)}
      </div>
    </div>
  );
}
