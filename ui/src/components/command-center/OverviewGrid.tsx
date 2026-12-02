import { useEffect, useMemo, useRef, useState } from "react";
import type { CharacterState } from "@paperclipai/shared";
import { AgentAvatar } from "../AgentAvatar";
import type { Spots } from "./handoff";
import {
  agentColor, bareTitle, clusters, doneOf, hhmm, lastSignOf, minsText, overviewLayout, quiet, spanText,
  type CcAgent, type CcTask, type CommandCenterData, type KidSize, type NeedRow, type TaskState,
} from "./model";

/*
 * The Overview level (mock `overview`): one ring per top-level task with its child tasks on a 270° arc,
 * a children-done ring around it, the caption under it, lone top-level tasks in one row, and agents as
 * tokens on the task they work on. A token walks (2.4 s) when its agent's spot changes; an idle agent
 * waits, hidden, above the map under the header's idle chip (`gateX`). Every task button calls `onOpen`.
 * Used by CommandCenterView.
 */

const WALK_MS = 2400;
/** The number of an identifier, as the rings show it: SEL-1302 → 1302. */
export const shortId = (identifier: string) => identifier.slice(identifier.lastIndexOf("-") + 1);

/** A task's status icon (done, in review, running, else open). Also used by TaskCards. */
export function StatusIc({ status }: { status: string }) {
  const cls = status === "done" ? "done" : status === "in_review" ? "rev" : status === "in_progress" ? "run" : "";
  return <i className={`cc-ic ${cls}`}>{status === "done" ? "✓" : ""}</i>;
}

/** The children-done ring: one segment per child task, the done ones lit. Amber when the cluster needs you. Also used by TaskCards. */
export function DoneRing({ r, done, all, waiting }: { r: number; done: number; all: number; waiting: boolean }) {
  const C = 2 * Math.PI * r, n = Math.max(all, 1), gap = Math.min(5, 360 / n / 3), seg = (360 / n - gap) * (C / 360);
  return (
    <svg className={`cc-prog ${waiting ? "w" : ""}`} viewBox={`${-r - 3} ${-r - 3} ${2 * r + 6} ${2 * r + 6}`} style={{ inset: -12 }} aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <circle key={i} className={i < done ? "d" : "all"} r={r} strokeDasharray={`${seg} ${C}`}
          transform={`rotate(${-90 + i * (360 / n) + gap / 2})`} />
      ))}
    </svg>
  );
}

type TokenAt = { x: number; y: number; ts: number; top: boolean };

export function OverviewGrid({ data, now, state, needs, spots, width, height, phone, gateX, onOpen }: {
  data: CommandCenterData;
  now: number;
  state: TaskState;
  needs: NeedRow[];
  spots: Spots;
  width: number;
  height: number;
  phone: boolean;
  gateX: number;
  onOpen: (taskId: string) => void;
}) {
  const { tickets, lone } = useMemo(() => clusters(data.tasks), [data.tasks]);
  const task = useMemo(() => new Map(data.tasks.map((t) => [t.id, t])), [data.tasks]);
  const agent = useMemo(() => new Map(data.agents.map((a) => [a.id, a])), [data.agents]);
  const sizeOf = (t: CcTask): KidSize => {
    const k = state.kindOf(t.id);
    return k === "live" || k === "quiet" || k === "need" ? "big" : k === "fail" ? "fail" : k === "done" ? "done" : "open";
  };
  const familyNeed = (root: CcTask, kids: CcTask[]) => needs.find((n) => n.issueId === root.id || kids.some((k) => k.id === n.issueId));
  const layout = overviewLayout(
    tickets.map((c) => ({ id: c.root.id, needHere: !!familyNeed(c.root, c.kids), kids: c.kids.map((k) => ({ id: k.id, size: sizeOf(k) })) })),
    lone.map((t) => t.id), width, height, phone,
  );
  const seated = new Set(Object.values(spots).filter((s): s is string => !!s));
  const at: Record<string, TokenAt> = {};

  // A token walks when its agent's spot changes. The walk class must land in the same render as the new
  // position, or the browser jumps instead of running the transition, so the change is found during render.
  type Walk = "in" | "out" | "move";
  const spotsKey = JSON.stringify(spots);
  const walk = useRef<{ key: string; prev: Spots; moved: Record<string, Walk> }>({ key: spotsKey, prev: spots, moved: {} });
  if (walk.current.key !== spotsKey) {
    const moved: Record<string, Walk> = {};
    for (const [id, s] of Object.entries(spots)) {
      const was = walk.current.prev[id] ?? null;
      if (was !== (s ?? null)) moved[id] = !was ? "in" : !s ? "out" : "move";
    }
    walk.current = { key: spotsKey, prev: spots, moved };
  }
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!Object.keys(walk.current.moved).length) return;
    const t = setTimeout(() => { walk.current.moved = {}; redraw((n) => n + 1); }, WALK_MS);
    return () => clearTimeout(t);
  }, [spotsKey]);
  const walking = walk.current.moved;

  const lines: { key: string; x1: number; y1: number; x2: number; y2: number; faint: boolean }[] = [];
  const nodes: React.ReactNode[] = [];
  const pt = (key: string, x: number, y: number, inner: React.ReactNode) => (
    <div key={key} className="cc-pt" style={{ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` }}>{inner}</div>
  );

  layout.clusters.forEach((spot, i) => {
    const c = tickets[i]!, k = c.root, done = k.status === "done", need = familyNeed(k, c.kids), run = state.runOf(k.id);
    const { done: nDone, all } = doneOf(c);
    at[k.id] = { x: spot.cx, y: spot.cy - spot.pr - 12 - spot.ts / 2, ts: spot.ts, top: true };
    spot.kids.forEach((ks) => {
      const t = task.get(ks.id)!, kind = state.kindOf(t.id), kRun = state.runOf(t.id);
      at[t.id] = { x: ks.x, y: ks.y, ts: spot.ts, top: false };
      lines.push({ key: `${k.id}>${t.id}`, x1: spot.cx, y1: spot.cy, x2: ks.x, y2: ks.y, faint: kind === "done" });
      const tip = `${kRun ? `${agent.get(kRun.agentId)?.name ?? "An agent"} works on ` : ""}${t.identifier} · ${t.title}`;
      if (kind === "done") {
        nodes.push(pt(t.id, ks.x, ks.y, <span className="c"><i className="cc-dotk" style={{ width: ks.d, height: ks.d }} title={`${t.identifier} done${t.completedAt ? ` at ${hhmm(t.completedAt)}` : ""} · ${t.title}`} /></span>));
        return;
      }
      const cls = kind === "need" ? "wait" : kRun ? "live" : kind === "fail" ? "fail" : "";
      nodes.push(pt(t.id, ks.x, ks.y, (
        <button className="c" data-testid="cc-task" data-task={t.identifier} aria-label={tip} title={tip} onClick={() => onOpen(t.id)}>
          <span className={`cc-ring ${cls} ${kind === "quiet" ? "quiet" : ""}`} style={{ width: ks.d, height: ks.d, ["--c" as string]: kRun ? agentColor(agent.get(kRun.agentId)) : "" }}>
            {kind === "fail" ? "!" : seated.has(t.id) ? null : <StatusIc status={kRun ? "in_progress" : t.status} />}
          </span>
        </button>
      )));
    });
    const cls = done ? "done" : need?.issueId === k.id ? "wait" : run ? "live" : "";
    nodes.push(pt(k.id, spot.cx, spot.cy, (
      <>
        <button className="c" data-testid="cc-task" data-task={k.identifier} aria-label={k.identifier} onClick={() => onOpen(k.id)}>
          <span className={`cc-ring par ${cls}`} style={{ width: spot.pr * 2, height: spot.pr * 2, ["--c" as string]: run ? agentColor(agent.get(run.agentId)) : "" }}>
            <DoneRing r={spot.pr + 7} done={nDone} all={all} waiting={!!need} />{shortId(k.identifier)}
          </span>
        </button>
        {need && <span className="t" style={{ top: spot.pr + 10 }}>
          <button className="cc-pill" data-testid="cc-pill" onClick={() => need.issueId && onOpen(need.issueId)}>Needs you <span className="cc-mono">{spanText(now - Date.parse(need.askedAt))}</span></button>
        </span>}
      </>
    )));
    const bad = [
      ...c.kids.filter((t) => state.kindOf(t.id) === "fail").map((t) => <span key={t.id}>run failed</span>),
      ...c.kids.flatMap((t) => { const r = state.runOf(t.id); return r && quiet(r, now) ? [<span key={t.id}>quiet {minsText(now - lastSignOf(r))}</span>] : []; }),
    ];
    nodes.push(pt(`cap:${k.id}`, spot.cx, spot.cy + spot.capY, (
      <button className={`t cc-cap ${done ? "dn" : ""}`} data-testid="cc-cap" style={{ width: Math.min(spot.w - 16, 260) }} onClick={() => onOpen(k.id)}>
        <b>{k.identifier}</b>
        {spot.s >= 0.8 && <span className="tt">{bareTitle(k.title)}</span>}
        <span className="stp">{done ? `done ${k.completedAt ? hhmm(k.completedAt) : ""}` : `${nDone} of ${all} done`}</span>
        {bad.length > 0 && <span className="badline">{bad.flatMap((b, n) => (n ? [" · ", b] : [b]))}</span>}
      </button>
    )));
  });

  const stepX = layout.lone.length > 1 ? layout.lone[1]!.x - layout.lone[0]!.x : 100;
  layout.lone.forEach((spot) => {
    const t = task.get(spot.id)!, kind = state.kindOf(t.id), run = state.runOf(t.id);
    at[t.id] = { x: spot.x, y: spot.y, ts: 24, top: false };
    const cls = kind === "need" ? "wait" : run ? "live" : kind === "fail" ? "fail" : "";
    nodes.push(pt(t.id, spot.x, spot.y, (
      <button className="c" data-testid="cc-task" data-task={t.identifier} style={{ transform: "translate(-50%, -15px)" }} onClick={() => onOpen(t.id)}
        title={`${t.identifier} · ${t.title}`}>
        <span className={`cc-lone ${kind === "done" ? "dn" : ""}`}>
          <span className={`cc-ring ${cls} ${kind === "quiet" ? "quiet" : ""}`} style={{ width: 30, height: 30, ["--c" as string]: run ? agentColor(agent.get(run.agentId)) : "" }}>
            {kind === "fail" ? "!" : seated.has(t.id) ? null : <StatusIc status={run ? "in_progress" : t.status} />}
          </span>
          {stepX < 72 ? shortId(t.identifier) : t.identifier}
        </span>
      </button>
    )));
  });

  // Tokens: on the task of the agent's spot, else hidden at the gate above the idle chip.
  const tokens = data.agents.map((a: CcAgent) => {
    const on = spots[a.id] ?? null, p = on ? at[on] : undefined;
    const run = data.runs.find((r) => r.agentId === a.id && r.issueId === on);
    const wait = !!p && !run;
    const pose: CharacterState = run ? (quiet(run, now) ? "confused" : "working") : wait ? "listening" : "sleepy";
    const ring = !p ? "#52525b" : !p.top ? "transparent" : wait ? "var(--cc-amber)" : agentColor(a);
    const ts = p ? p.ts : phone ? 26 : 32;
    const x = p ? p.x : gateX, y = p ? p.y : -34;
    const walk = walking[a.id];
    return (
      <div key={a.id} className={`cc-pt cc-tokp ${walk ? `walk ${walk}` : ""}`} data-testid="cc-token" data-agent={a.name} data-on={on ?? ""}
        style={{ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`, opacity: p ? 1 : 0 }}>
        <span className="c"><span className="cc-tok" style={{ ["--r" as string]: ring, ["--ts" as string]: `${ts}px` }}>
          <AgentAvatar agent={a} appearance={a.appearance} icon={a.icon} name={a.name} size={32} pose={pose} muted={!p} />
        </span></span>
      </div>
    );
  });

  return (
    <div className="cc-nodes" data-testid="cc-overview" style={{ height: layout.h }}>
      <svg className="cc-links" width={layout.w} height={layout.h}>
        {lines.map((l) => <line key={l.key} className={l.faint ? "faint" : ""} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />)}
      </svg>
      {nodes}
      <div className="cc-toks">{tokens}</div>
    </div>
  );
}
