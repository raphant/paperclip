import { useEffect, useRef, useState } from "react";
import { AgentAvatar } from "../AgentAvatar";
import { Link } from "../../lib/router";
import type { Spots } from "./handoff";
import {
  agentColor, bareTitle, earlierToday, familyOf, fpOf, gateOf, hhmm, isOpenRow, minsText, needKey, PAST_ROWS, quiet, lastSignOf, RANK, reviewMax, reviewRound, roundText, spanText, stuckKey, taskOfItem, zoneName,
  type CcAgent, type CcLine, type CcRun, type CcTask, type CommandCenterData, type NeedRow, type PastRow, type StuckRow, type TaskState,
} from "./model";
import { NeedCard, type CloseUpActions } from "./NeedCard";
import { StatusIc } from "./OverviewGrid";
import { Lamps, rowCtx, statusText, TaskRow } from "./TaskCards";

/*
 * The Close-up level (mock `c=thread`): one task as one column in time order. The head (id, FP or the
 * top-level task it is in, title, the flow line), "Earlier today on this task" (its runs that finished today
 * and its children done today, `earlierToday`, folded to 4 rows, 3 on a phone), then "Now": what needs you
 * (NeedCard), the live run with a box to steer it, the failed run with Retry, and the open child tasks
 * (TaskRow). The steer box posts a comment; Retry calls `actions.retry` and shows a refusal as a red line.
 * Each action ends with one toast. A dock row whose task is not in the task list opens `OffMap` instead.
 * Used by CommandCenterView.
 */

const LINE_MARK: Record<CcLine["kind"], string> = { tool: "›", out: "←", you: "▸", thought: "…" };
const SCREEN_LINES = 11;
const TOAST_MS = 3200;

function RunView({ run, task, agent, now, actions, toast }: {
  run: CcRun; task: CcTask; agent: CcAgent | undefined; now: number; actions: CloseUpActions; toast: (text: string) => void;
}) {
  const name = agent?.name ?? "The agent", color = agentColor(agent), isQuiet = quiet(run, now);
  const steers = run.agentId === task.assigneeAgentId;
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const send = async () => {
    const v = text.trim();
    if (!v || busy) return;
    setBusy(true); setErr(null);
    try { await actions.steer(task.id, v); setText(""); toast(`Sent to ${name}.`); }
    catch (e) { setErr(e instanceof Error ? e.message : "The comment was not posted."); }
    finally { setBusy(false); }
  };
  const tail = run.lines.slice(-SCREEN_LINES);
  return (
    <div className="cc-act" data-testid="cc-run-view" style={{ ["--c" as string]: color }}>
      <div className="cc-kick live"><span className="cc-dot ping" style={{ color }} />Live<span className="w" style={{ color }}>{run.startedAt ? spanText(now - Date.parse(run.startedAt)) : ""}</span></div>
      <div className="cc-sub">
        <AgentAvatar agent={agent} appearance={agent?.appearance} icon={agent?.icon} name={name} size={20} pose={isQuiet ? "confused" : "working"} />
        <span>{name}</span>
        {isQuiet && <span className="cc-chip red">quiet for {minsText(now - lastSignOf(run))}</span>}
      </div>
      <div className="cc-screen" data-testid="cc-screen">
        {tail.length ? tail.map((l, i) => (
          <div key={run.lines.length - tail.length + i} className={`cc-tl ${l.kind}`}>
            <i>{LINE_MARK[l.kind]}</i><span>{l.kind === "you" ? "You: " : ""}{l.text}{i === tail.length - 1 && !isQuiet && <b className="cc-caret" />}</span>
          </div>
        )) : <div className="cc-tl thought"><i>…</i><span>No lines yet.{!isQuiet && <b className="cc-caret" />}</span></div>}
      </div>
      <div className="cc-row">
        <input type="text" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void send(); }}
          placeholder={steers ? "Type a line to steer this run" : "Type a comment"} aria-label={steers ? `Steer ${name}` : `Comment to ${name}`} data-testid="cc-steer-input" />
        <button className="cc-btn go" disabled={!text.trim() || busy} onClick={() => void send()} data-testid="cc-steer-send">Send</button>
      </div>
      {err && <div className="cc-err" data-testid="cc-steer-error">{err}</div>}
      <div className="cc-hint" data-testid="cc-steer-label">{steers ? `Steer ${name}. Your line goes to the task as a comment.` : `Comment. ${name} reads it at its next wake.`}</div>
    </div>
  );
}

function FailCard({ fail, task, agent, actions, toast }: {
  fail: Extract<StuckRow, { kind: "fail" }>; task: CcTask | undefined; agent: CcAgent | undefined; actions: CloseUpActions; toast: (text: string) => void;
}) {
  const name = agent?.name ?? "The agent", at = Date.parse(fail.at);
  // `sent` stays true after a Retry the server took, so the card cannot send a second one before it leaves.
  const [busy, setBusy] = useState(false), [sent, setSent] = useState(false), [err, setErr] = useState<string | null>(null);
  const retry = async () => {
    if (!fail.agentId || busy || sent) return;
    setBusy(true); setErr(null);
    try { await actions.retry(fail.agentId, fail.item.subject.id); setSent(true); toast(`${name} starts again.`); }
    catch (e) { setErr(e instanceof Error ? e.message : "Retry was refused."); }
    finally { setBusy(false); }
  };
  return (
    <div className="cc-act" data-testid="cc-fail-card">
      <div className="cc-kick bad"><span className="cc-dot" />Run failed<span className="w">{hhmm(at)} {zoneName(at)}</span></div>
      <div className="cc-sub"><AgentAvatar agent={agent} appearance={agent?.appearance} icon={agent?.icon} name={name} size={20} pose="confused" /><span>{name}</span></div>
      <div className="cc-brief bad">{fail.text.replace(/\.$/, "")}.</div>
      {err && <div className="cc-err" data-testid="cc-retry-error">{err}</div>}
      <div className="cc-row">
        <button className="cc-btn go bad" disabled={busy || sent || !fail.agentId} onClick={() => void retry()} data-testid="cc-retry">{sent ? "Retry sent" : "Retry"}</button>
        {task ? <Link className="cc-btn" to={`/issues/${task.identifier}`} disableIssueQuicklook>Open {task.identifier}</Link>
          : fail.agentId && <Link className="cc-btn" to={`/agents/${fail.agentId}/runs/${fail.item.subject.id}`} disableIssueQuicklook>Open the run</Link>}
      </div>
    </div>
  );
}

/**
 * The Close-up of a dock row whose task is not in the task list (past the list's limit, or a card or run with no
 * task): the row's card with its answer block, failed run with Retry, or quiet run, and a link to the task page.
 */
function OffMap({ data, now, openId, needs, fails, agents, identifierOf, actions, bar, toast }: {
  data: CommandCenterData; now: number; openId: string | null; needs: NeedRow[]; fails: StuckRow[]; agents: Map<string, CcAgent>;
  identifierOf: (taskId: string) => string; actions: CloseUpActions; bar: React.ReactNode; toast: (text: string) => void;
}) {
  const need = needs.find((n) => needKey(n) === openId);
  const fail = fails.find((f): f is Extract<StuckRow, { kind: "fail" }> => f.kind === "fail" && stuckKey(f) === openId);
  const run = data.runs.find((r) => (r.issueId ?? r.id) === openId);
  if (!need && !fail && !run) {
    return <div className="cc-close" data-testid="cc-close" data-open="">{bar}<div className="cc-later"><div><b>No task to open</b>It may be done before today, or not in this company.</div></div></div>;
  }
  const task = need ? taskOfItem(need.item) : fail ? taskOfItem(fail.item) : undefined;
  const runTask: CcTask | undefined = task ?? (run?.issueId ? { id: run.issueId, identifier: identifierOf(run.issueId), title: "", status: "", parentId: null, blockedByIds: [], assigneeAgentId: run.agentId, updatedAt: null, completedAt: null } : undefined);
  const name = runTask?.identifier ?? "No task";
  return (
    <div className="cc-close" data-testid="cc-close" data-open={name} data-offmap="">
      {bar}
      <div className="cc-cumain">
        <div className="cc-cup">
          <div className="cc-cuh">
            <div className="cc-cuid"><span className="id cc-mono">{name}</span></div>
            <h1>{bareTitle(runTask?.title ?? "") || need?.question || (run ? "A run" : "A failed run")}</h1>
            <div className="cc-cuflow"><span className="stepl" data-testid="cc-offmap">Not on the map: the page's task list does not have this task.</span></div>
          </div>
          <div className="cc-cunow">
            <div className="cc-lbl">Now</div>
            {need && <NeedCard need={need} now={now} task={task} agents={agents} identifierOf={identifierOf} actions={actions} onAnswered={() => { actions.refreshDay(); toast(`Answered ${name}.`); }} />}
            {fail && <FailCard key={fail.item.id} fail={fail} task={task} agent={fail.agentId ? agents.get(fail.agentId) : undefined} actions={actions} toast={toast} />}
            {run && runTask && <RunView run={run} task={runTask} agent={agents.get(run.agentId)} now={now} actions={actions} toast={toast} />}
          </div>
          {!need && !fail && (runTask
            ? <div className="cc-cufoot"><Link className="cc-lnk" to={`/issues/${runTask.id}`} disableIssueQuicklook data-testid="cc-open">Open {runTask.identifier} →</Link></div>
            : run && <div className="cc-cufoot"><Link className="cc-lnk" to={`/agents/${run.agentId}/runs/${run.id}`} disableIssueQuicklook data-testid="cc-open">Open the run →</Link></div>)}
        </div>
      </div>
    </div>
  );
}

function PastRowView({ row, agents, onOpen }: { row: PastRow; agents: Map<string, CcAgent>; onOpen: (id: string) => void }) {
  if (row.kind === "done") {
    return (
      <div className="cc-prow">
        <span className="cc-mono">{hhmm(row.at)}</span><StatusIc status="done" />
        <button className="pw cc-lnk" onClick={() => onOpen(row.task.id)}><span className="id">{row.task.identifier}</span> done · {row.task.title}</button>
      </div>
    );
  }
  const r = row.run, a = agents.get(r.agentId), end = Date.parse(r.finishedAt ?? "");
  const bad = r.status === "failed" || r.status === "timed_out";
  return (
    <div className="cc-prow">
      <span className="cc-mono">{hhmm(row.at)} to {hhmm(end)}</span>
      <AgentAvatar agent={a} appearance={a?.appearance} icon={a?.icon} name={a?.name} size={20} pose="rest" />
      <span className="pw"><b>{a?.name ?? "An agent"}</b> worked {minsText(end - row.at)}</span>
      {bad ? <span className="po bad">run {r.status.replace("_", " ")}</span> : r.status === "cancelled" ? <span className="po">cancelled</span> : <span />}
    </div>
  );
}

export function CloseUp({ data, now, openId, state, needs, fails, spots, agents, identifierOf, backName, phone, actions, onBack, onOpen }: {
  data: CommandCenterData;
  now: number;
  openId: string | null;
  state: TaskState;
  needs: NeedRow[];
  fails: StuckRow[];
  spots: Spots;
  agents: Map<string, CcAgent>;
  identifierOf: (taskId: string) => string;
  backName: string;
  phone: boolean;
  actions: CloseUpActions;
  onBack: () => void;
  onOpen: (taskId: string) => void;
}) {
  const [toastText, setToastText] = useState<{ text: string; n: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const toast = (text: string) => {
    setToastText((t) => ({ text, n: (t?.n ?? 0) + 1 }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToastText(null), TOAST_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const [pastOpen, setPastOpen] = useState(false);
  useEffect(() => setPastOpen(false), [openId]);

  const task = new Map(data.tasks.map((t) => [t.id, t]));
  const t = openId ? task.get(openId) : undefined;
  const bar = <div className="cc-cubar"><button className="cc-cuback" data-testid="cc-back" onClick={onBack}>‹ {backName}</button></div>;
  if (!t) {
    const off = <OffMap data={data} now={now} openId={openId} needs={needs} fails={fails} agents={agents} identifierOf={identifierOf} actions={actions} bar={bar} toast={toast} />;
    return <>{off}{toastText && <div key={toastText.n} className="cc-toast" role="status" data-testid="cc-toast">{toastText.text}</div>}</>;
  }

  let root = t;
  while (root.parentId && task.get(root.parentId)) root = task.get(root.parentId)!;
  const top = root.id === t.id, fp = fpOf(root.title);
  const need = state.needOf(t.id), run = state.runOf(t.id);
  const fail = fails.find((f): f is Extract<StuckRow, { kind: "fail" }> => f.kind === "fail" && f.issueId === t.id);
  const family = familyOf(data.tasks, t.id);
  const kids = data.tasks.filter((k) => k.id !== t.id && family.has(k.id));
  const open = kids.filter((k) => isOpenRow(k, state.kindOf)).sort((a, b) => RANK[state.kindOf(a.id)] - RANK[state.kindOf(b.id)] || a.identifier.localeCompare(b.identifier, undefined, { numeric: true }));
  // As on the Tasks cards (`isOpenRow`, `doneOf`): a cancelled child is neither open work nor done.
  const doneKids = kids.filter((k) => k.status === "done").length;
  const gate = gateOf(data, needs, t.id);
  const assignee = t.assigneeAgentId ? agents.get(t.assigneeAgentId)?.name : null;
  const past = earlierToday(data.past, data.tasks, t.id, now, pastOpen ? Infinity : phone ? PAST_ROWS.phone : PAST_ROWS.desk);
  const ctx = rowCtx(data, now, state, fails, spots, onOpen);
  const done = t.status === "done", doneAt = t.completedAt ? Date.parse(t.completedAt) : NaN;
  const rest = need || run || fail ? null
    : done ? `Done${Number.isFinite(doneAt) ? ` at ${hhmm(doneAt)} ${zoneName(doneAt)}` : " before today"}.`
    : open.length ? null : `${t.status === "in_review" ? "In review. " : ""}No live run right now.`;

  return (
    <div className="cc-close" data-testid="cc-close" data-open={t.identifier}>
      {bar}
      <div className="cc-cumain">
        <div className="cc-cup">
          <div className="cc-cuh">
            <div className="cc-cuid">
              <span className="id cc-mono">{t.identifier}</span>
              {top ? fp && <span>{fp}</span>
                : <button className="cc-lnk" data-testid="cc-parent" onClick={() => onOpen(root.id)}>in {root.identifier}{fp ? ` · ${fp}` : ""} ›</button>}
            </div>
            <h1>{bareTitle(t.title) || t.identifier}</h1>
            <div className="cc-cuflow">
              {gate && <span className="g1" data-testid="cc-gate">Gate 1 · {roundText(gate.item)} <Lamps round={reviewRound(gate.item)} max={reviewMax(gate.item)} /></span>}
              <span className="stepl" data-testid="cc-flow">{[statusText(t), assignee, kids.length ? `${doneKids} of ${kids.length} children done` : null].filter(Boolean).join(" · ")}</span>
            </div>
          </div>

          <div className="cc-cupast" data-testid="cc-past">
            <div className="cc-lbl">Earlier today on this task</div>
            {past.more > 0 && <button className="cc-fold pf" data-testid="cc-past-more" onClick={() => setPastOpen(true)}>{past.more} more before that<span className="tm">show ↑</span></button>}
            {past.rows.length ? past.rows.map((r) => <PastRowView key={r.kind === "run" ? r.run.id : r.task.id} row={r} agents={agents} onOpen={onOpen} />)
              : <div className="cc-prow none">Nothing finished on it yet{run?.startedAt ? `. It started with this run at ${hhmm(run.startedAt)}` : ""}.</div>}
          </div>

          <div className="cc-cunow">
            <div className="cc-lbl">Now</div>
            {need && <NeedCard need={need} now={now} task={t} agents={agents} identifierOf={identifierOf} actions={actions} onAnswered={() => { actions.refreshDay(); toast(`Answered ${t.identifier}.`); }} />}
            {run && <RunView run={run} task={t} agent={agents.get(run.agentId)} now={now} actions={actions} toast={toast} />}
            {fail && <FailCard key={fail.item.id} fail={fail} task={t} agent={fail.agentId ? agents.get(fail.agentId) : undefined} actions={actions} toast={toast} />}
            {rest && <div className="cc-curest" data-testid="cc-rest">{done && <StatusIc status="done" />}<span>{rest}</span></div>}
            <div className="cc-cukids" data-testid="cc-kids">
              <div className="cc-lbl">{kids.length ? `Child tasks · ${[open.length && `${open.length} open`, doneKids && `${doneKids} done`].filter(Boolean).join(", ")}` : "No child tasks"}</div>
              {open.map((k) => <TaskRow key={k.id} id={k.id} rootId={t.id} ctx={ctx} />)}
            </div>
          </div>

          {!need && !fail && <div className="cc-cufoot"><Link className="cc-lnk" to={`/issues/${t.identifier}`} disableIssueQuicklook data-testid="cc-open">Open {t.identifier} →</Link></div>}
        </div>
      </div>
      {toastText && <div key={toastText.n} className="cc-toast" role="status" data-testid="cc-toast">{toastText.text}</div>}
    </div>
  );
}
