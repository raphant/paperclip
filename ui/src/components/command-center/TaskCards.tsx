import type { CharacterState } from "@paperclipai/shared";
import { AgentAvatar } from "../AgentAvatar";
import type { Spots } from "./handoff";
import {
  agentColor, bareTitle, cardRows, clusters, hhmm, lastSignOf, minsText, quiet, reviewKind, reviewMax, reviewRound, spanText,
  type CcAgent, type CcLine, type CcTask, type Cluster, type CommandCenterData, type StuckRow, type TaskState,
} from "./model";
import { DoneRing, shortId, StatusIc } from "./OverviewGrid";

/*
 * The Tasks level (mock `?t=cards`): every cluster in its Overview order as one short card. The head is the
 * top-level task (children-done ring, id, "n of m done", status, title); then up to 4 rows of open tasks, worst
 * first (`cardRows`); then "+N more open" and the "n done" fold, which both open the top-level task's Close-up.
 * Lone top-level tasks share one box at the end. The column count comes from the caller, as at the Overview. An agent's face sits on its row; it has a coloured ring when
 * the agent stands on that task (`agentSpots`), else it shows dimmed. Every tap calls `onOpen`.
 * Used by CommandCenterView; `TaskRow` also draws the Close-up's child list (CloseUp).
 */

const LINE_MARK: Record<CcLine["kind"], string> = { tool: "› ", out: "← ", you: "You: ", thought: "" };
export const statusText = (t: CcTask) => (t.status === "done" ? `done${t.completedAt ? ` ${hhmm(t.completedAt)}` : ""}` : t.status.replace(/_/g, " "));

function Seat({ agent, pose, here, ring }: { agent: CcAgent | undefined; pose: CharacterState; here: boolean; ring: string }) {
  if (!agent) return null;
  return (
    <span className={`cc-seat ${here ? "here" : ""}`} style={{ ["--r" as string]: ring }}>
      <AgentAvatar agent={agent} appearance={agent.appearance} icon={agent.icon} name={agent.name} size={32} pose={pose} />
    </span>
  );
}

/** One lamp per allowed Gate 1 round, lit up to the round, the last one red. None when the limit is unknown or over 6. */
export function Lamps({ round, max }: { round: number; max: number | null }) {
  if (!max || max > 6) return null;
  return (
    <span className="cc-lamps" title={`Gate 1: round ${round} of ${max}. After send-back ${max} it comes to you.`}>
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => <i key={n} className={n <= round ? (n === max ? "last" : "on") : ""} />)}
    </span>
  );
}

/** What a task row needs to draw itself. TaskCards and the Close-up's child list build one per render. */
export type RowCtx = {
  now: number;
  state: TaskState;
  fails: StuckRow[];
  spots: Spots;
  task: Map<string, CcTask>;
  agent: Map<string, CcAgent>;
  onOpen: (taskId: string) => void;
};

export function rowCtx(data: CommandCenterData, now: number, state: TaskState, fails: StuckRow[], spots: Spots, onOpen: (taskId: string) => void): RowCtx {
  return { now, state, fails, spots, onOpen, task: new Map(data.tasks.map((t) => [t.id, t])), agent: new Map(data.agents.map((a) => [a.id, a])) };
}

/**
 * One task row (mock `taskCard`): what needs you, the live or quiet run with its last line, the failed run,
 * or the plain open task. A tap opens the task. `rootId` is the card's top-level task, whose id the need row leaves out.
 */
export function TaskRow({ id, rootId, ctx }: { id: string; rootId: string; ctx: RowCtx }) {
  const { now, state, fails, spots, task, agent, onOpen } = ctx;
  const here = (agentId: string | null | undefined, taskId: string) => !!agentId && spots[agentId] === taskId;
  const name = (aid: string | null | undefined) => (aid && agent.get(aid)?.name) || "An agent";
  const t = task.get(id)!, kind = state.kindOf(id), idt = <span className="id">{t.identifier}</span>;
  const need = state.needOf(id), run = state.runOf(id), fail = fails.find((f) => f.kind === "fail" && f.issueId === id);
  let inner: React.ReactNode, seat = true, style: React.CSSProperties | undefined;
  if (need) {
    const who = need.holds[0], gate = need.item.sourceKind === "review" && reviewKind(need.item) === "Gate 1";
    inner = <>
      <Seat agent={who ? agent.get(who) : undefined} pose="listening" here={here(who, id)} ring="var(--cc-amber)" />
      <span className="r1"><b className="nk"><span className="cc-dot ping" /><span>{gate ? "Gate 1" : need.kicker}</span></b>{gate && <Lamps round={reviewRound(need.item)} max={reviewMax(need.item)} />}<span className="tm">{spanText(now - Date.parse(need.askedAt))}</span></span>
      <span className="q">{need.question}</span>
      <span className="r1">{id === rootId ? null : idt}<span className="dt"><span className="nm">{name(who)}</span><span>&nbsp;{need.item.sourceKind === "review" ? "waits since" : "asked at"} {hhmm(need.askedAt)}</span></span></span>
    </>;
  } else if (run) {
    const a = agent.get(run.agentId), color = agentColor(a), last = run.lines[run.lines.length - 1];
    style = { ["--c" as string]: color };
    inner = <>
      <Seat agent={a} pose={kind === "quiet" ? "confused" : "working"} here={here(run.agentId, id)} ring={color} />
      <span className="r1"><b style={{ color }}>{a?.name ?? "An agent"}</b>
        {quiet(run, now) ? <span className="tm bad">quiet {minsText(now - lastSignOf(run))}</span>
          : <><span className="cc-dot ping" style={{ color }} /><span className="tm">{run.startedAt ? spanText(now - Date.parse(run.startedAt)) : ""}</span></>}
      </span>
      <span className="ti">{idt} {t.title}</span>
      {last && <span className="ln">{LINE_MARK[last.kind]}{last.text}</span>}
    </>;
  } else if (fail?.kind === "fail") {
    inner = <>
      <Seat agent={fail.agentId ? agent.get(fail.agentId) : undefined} pose="confused" here={here(fail.agentId, id)} ring="var(--cc-red)" />
      <span className="r1"><b className="bad">Run failed {hhmm(fail.at)}</b><span className="tm bad">Retry</span></span>
      <span className="ti">{idt} {t.title}</span>
      <span className="ln">{name(fail.agentId)} · {fail.text.replace(/^Run failed: /, "")}</span>
    </>;
  } else {
    seat = false;
    inner = <>
      <span className="r1"><StatusIc status={t.status} />{idt}<span className="tm">{t.status === "in_review" ? "in review" : "no live run"}</span></span>
      <span className="ti">{t.title}</span>
    </>;
  }
  return (
    <button className={`cc-trow ${kind} ${seat ? "has-seat" : ""}`} data-testid="cc-card-row" data-task={t.identifier} style={style} onClick={() => onOpen(id)}>
      {inner}
    </button>
  );
}

export function TaskCards({ data, now, state, fails, spots, cols, onOpen }: {
  data: CommandCenterData;
  /** Grid columns, the same count as the Overview (`columnsFor`), so a cluster keeps its place. */
  cols: number;
  now: number;
  state: TaskState;
  fails: StuckRow[];
  spots: Spots;
  onOpen: (taskId: string) => void;
}) {
  const { tickets, lone } = clusters(data.tasks);
  const ctx = rowCtx(data, now, state, fails, spots, onOpen);
  const agent = ctx.agent;

  const card = (c: Cluster) => {
    const k = c.root, isDone = k.status === "done", { rows, more, done, all } = cardRows(c, state.kindOf);
    const waiting = state.kindOf(k.id) === "need" || c.kids.some((t) => state.kindOf(t.id) === "need");
    const run = state.runOf(k.id);
    const ringCls = isDone ? "done" : state.kindOf(k.id) === "need" ? "wait" : run ? "live" : "";
    const allLink = <span className="tm">{all === 1 ? "1 task" : `all ${all} tasks`} →</span>;
    return (
      <div key={k.id} className={`cc-card ${waiting ? "wait" : ""} ${isDone ? "dn" : ""}`} data-testid="cc-card" data-task={k.identifier}>
        <button className="cc-chead" data-testid="cc-card-head" onClick={() => onOpen(k.id)}>
          <span className="hub">
            <span className={`cc-ring par ${ringCls}`} style={{ width: 40, height: 40, ["--c" as string]: run ? agentColor(agent.get(run.agentId)) : "" }}>
              <DoneRing r={27} done={done} all={all} waiting={waiting} />{shortId(k.identifier)}
            </span>
          </span>
          <span className="hx">
            <b>{k.identifier}{!isDone && <span className="of">{done} of {all} done</span>}</b>
            <span className="stp">{statusText(k)}</span>
          </span>
          <span className="tt2">{bareTitle(k.title)}</span>
        </button>
        {rows.map((id) => <TaskRow key={id} id={id} rootId={k.id} ctx={ctx} />)}
        {more > 0 && <button className="cc-fold" data-testid="cc-more-open" onClick={() => onOpen(k.id)}>+{more} more open{allLink}</button>}
        {!rows.length && !isDone && <div className="cc-calm">No open task right now.</div>}
        {done > 0 && <button className="cc-fold" data-testid="cc-done-fold" onClick={() => onOpen(k.id)}><StatusIc status="done" />{done} done{allLink}</button>}
      </div>
    );
  };

  return (
    <div className="cc-tasks" data-testid="cc-tasks">
      <div className="cc-tgrid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {tickets.map(card)}
        {lone.length > 0 && (
          <div className="cc-lonebox" data-testid="cc-lonebox">
            <span className="cc-lbl">No child tasks · {lone.length}</span>
            {lone.map((t) => {
              const kind = state.kindOf(t.id);
              const tm = kind === "need" ? "needs you" : kind === "fail" ? "run failed" : kind === "live" || kind === "quiet" ? kind : statusText(t);
              return (
                <button key={t.id} className={`r1 ${kind === "done" ? "dn" : ""} ${kind === "need" ? "need" : kind === "fail" || kind === "quiet" ? "bad" : ""}`}
                  data-testid="cc-lone-row" data-task={t.identifier} title={`${t.identifier} · ${t.title}`} onClick={() => onOpen(t.id)}>
                  <StatusIc status={t.status} /><span className="id">{t.identifier}</span><span className="tm">{tm}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
