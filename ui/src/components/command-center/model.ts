import type { AgentAppearance, AttentionItem } from "@paperclipai/shared";
import type { Spots } from "./handoff";

/*
 * The Command center's view model. The page builds it from the issue list, live runs, agents and
 * the attention feed; the story builds it from fixture data. The views only render it.
 * Every function here is pure: pass `now` in, never read the clock.
 */

export type CcAgent = { id: string; name: string; appearance: AgentAppearance | null; icon: string | null };

export type CcTask = {
  id: string;
  identifier: string;
  title: string;
  status: string;
  parentId: string | null;
  /** Every task that blocks this one (compact list `blockedBy`). */
  blockedByIds: string[];
  assigneeAgentId: string | null;
  updatedAt: string | null;
  completedAt: string | null;
};

export type CcLine = { kind: "thought" | "tool" | "out" | "you"; text: string };

/** A running run. `lines` is the transcript tail, oldest first. */
export type CcRun = {
  id: string;
  agentId: string;
  issueId: string | null;
  startedAt: string | null;
  /** Patched by every `heartbeat.run.log` event (LiveUpdatesProvider), so it moves while the run writes. */
  lastEventAt: string | null;
  lastOutputAt: string | null;
  lines: CcLine[];
};

/** A run that has finished (the company's run list, summary form). `issueId` comes from the run's context. */
export type CcPastRun = { id: string; agentId: string; issueId: string | null; status: string; startedAt: string | null; finishedAt: string | null };

/** One row of the company activity log, as the day view reads it (`since` = start of today, `DAY_ACTIONS`). */
export type CcActivity = {
  id: string;
  action: string;
  actorType: string;
  actorId: string;
  /** The issue id when the row is about an issue. */
  entityId: string;
  createdAt: string;
  details: Record<string, unknown> | null;
};

/**
 * `past` is read only while a Close-up or the day view is open; it may be empty.
 * `activity` is today's activity rows (undefined until read); `activityCut` is true when the read hit
 * `DAY_ACTIVITY_LIMIT`, so rows older than the oldest one read are missing; `activityFailed` is true when the
 * read failed and nothing was read before.
 */
export type CommandCenterData = {
  tasks: CcTask[]; agents: CcAgent[]; runs: CcRun[]; attention: AttentionItem[]; past: CcPastRun[];
  activity?: CcActivity[]; activityCut?: boolean; activityFailed?: boolean;
};

/**
 * A live run with no event for this long is quiet. Set from bazzite prod (2026-12-01): in 107 runs that
 * finished fine, the longest gap between log lines was 96.5 s (p99 7 s). Change it here only.
 */
export const QUIET_MIN_MS = 2 * 60_000;
/** At or below this width the page uses the phone layout, as the mock's `@media (max-width: 860px)`. */
export const PHONE_MAX_WIDTH = 860;
/** Attention sources that go in "Needs you". `failed_run` goes in "Stuck or failed". */
export const NEED_SOURCES = new Set(["issue_thread_interaction", "approval", "decision", "review"]);

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);
const byNumber = (a: { identifier: string }, b: { identifier: string }) => a.identifier.localeCompare(b.identifier, undefined, { numeric: true });
const meta = (item: AttentionItem) => item.subject.metadata ?? {};
const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** An agent's color, from its avatar palette. */
export function agentColor(agent: CcAgent | undefined): string {
  return agent?.appearance ? `var(--agent-cap-v1-${agent.appearance.paletteId}-b)` : "#a1a1aa";
}

/** The local calendar day of a time, as YYYY-MM-DD in the browser's time zone. */
export function localDay(t: string | number): string {
  return new Date(t).toLocaleDateString("en-CA");
}

// ---------------------------------------------------------------- attention

/** The task an attention item is about. Review items carry it as the subject; the rest in metadata or `relatedIssue`. */
export function issueOf(item: AttentionItem): string | null {
  if (item.subject.kind === "issue") return item.subject.id;
  return str(meta(item).issueId) ?? item.relatedIssue?.id ?? null;
}

/** The label of a `review` item, from the server's `reviewCase`. Null for a review that waits on an approval: the approval row shows instead. */
export function reviewKind(item: AttentionItem): "Gate 1" | "Review" | "Stalled review" | null {
  switch (meta(item).reviewCase) {
    case "stalled": return "Stalled review";
    case "approval": return null;
    case "person_reviewer": return "Gate 1";
    default: return "Review";
  }
}

/** The Gate 1 round of a review item: agent send-backs on the current stage. */
export function reviewRound(item: AttentionItem): number {
  const n = meta(item).changesRequestedCount;
  return typeof n === "number" ? n : 0;
}

/** The review's limit of agent send-backs before it comes to a person (`maxReviewRounds`), or null when the server did not send it. */
export function reviewMax(item: AttentionItem): number | null {
  const n = meta(item).maxReviewRounds;
  return typeof n === "number" && n > 0 ? n : null;
}

/** "round 2 of 3", or "round 2" when the limit is not known. */
export function roundText(item: AttentionItem): string {
  const max = reviewMax(item);
  return `round ${reviewRound(item)}${max ? ` of ${max}` : ""}`;
}

function kickerOf(item: AttentionItem): string {
  if (item.sourceKind === "review") {
    const kind = reviewKind(item);
    return kind === "Gate 1" ? `Gate 1 · ${roundText(item)}` : kind ?? "Review";
  }
  if (item.sourceKind === "approval") return "Approval";
  if (item.sourceKind === "issue_thread_interaction" && meta(item).kind === "ask_user_questions") return "Question";
  return "Decision";
}

function questionOf(item: AttentionItem): string {
  const d = item.detail as Record<string, unknown> | null;
  if (item.sourceKind !== "review" && d) {
    for (const key of ["promptExcerpt", "firstQuestionText", "summaryExcerpt", "title"]) if (str(d[key])) return d[key] as string;
  }
  return item.subject.title ?? item.relatedIssue?.title ?? item.whyNow;
}

/** The agent whose work waits on the item. During a person's review the task has no agent assignee; the server sends `returnAgentId`. */
function waitingAgentOf(item: AttentionItem): string | null {
  if (item.sourceKind === "review") return str(meta(item).returnAgentId) ?? str(meta(item).assigneeAgentId);
  return str(item.relatedIssue?.metadata?.assigneeAgentId) ?? str(meta(item).createdByAgentId) ?? item.resolverAudience?.createdByAgentId ?? null;
}

export type NeedRow = {
  item: AttentionItem;
  issueId: string | null;
  kicker: string;
  askedAt: string;
  question: string;
  /** Agents held: the waiting agent, then the assignees of tasks blocked by this task or its children. */
  holds: string[];
  /** Open tasks outside this task's tree that wait on it (their `blockedBy` names it or a task under it). */
  blockedIds: string[];
};

/**
 * The tasks a Needs you or Stuck or failed row is on: the page keeps them on the map even when they are done
 * before today or cancelled, so a tap on the row opens their Close-up. Used by pages/CommandCenter.tsx.
 */
export function pinnedTaskIds(attention: AttentionItem[], runs: { issueId: string | null }[]): Set<string> {
  const ids = attention.filter((i) => NEED_SOURCES.has(i.sourceKind) || i.sourceKind === "failed_run").map(issueOf);
  return new Set([...ids, ...runs.map((r) => r.issueId)].filter((id): id is string => !!id));
}

/** What a dock row opens in the Close-up (`openId`): its task, else the row's own id (a card or run with no task). */
export const needKey = (n: NeedRow) => n.issueId ?? n.item.id;
export const stuckKey = (s: StuckRow) => s.issueId ?? s.id;

/** A stand-in for the task an attention item is on when the task list does not have it, from the item's own issue. */
export function taskOfItem(item: AttentionItem): CcTask | undefined {
  const s = item.subject.kind === "issue" ? item.subject : item.relatedIssue;
  const id = s?.id ?? issueOf(item);
  if (!id) return undefined;
  return {
    id, identifier: s?.identifier ?? id, title: s?.title ?? "", status: s?.status ?? "",
    parentId: null, blockedByIds: [], assigneeAgentId: null, updatedAt: null, completedAt: null,
  };
}

/** The ids of a task and everything under it. */
export function familyOf(tasks: CcTask[], id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of tasks) if (t.parentId && out.has(t.parentId) && !out.has(t.id)) { out.add(t.id); grew = true; }
  }
  return out;
}

/** The "Needs you" rows, oldest first. */
export function needsOf(data: CommandCenterData): NeedRow[] {
  const rows: NeedRow[] = [];
  for (const item of data.attention) {
    if (!NEED_SOURCES.has(item.sourceKind)) continue;
    if (item.sourceKind === "review" && reviewKind(item) === null) continue;
    const issueId = issueOf(item);
    const family = issueId ? familyOf(data.tasks, issueId) : new Set<string>();
    const blocked = data.tasks.filter((t) => !family.has(t.id) && t.status !== "done" && t.status !== "cancelled" && t.blockedByIds.some((b) => family.has(b)));
    const holds = [waitingAgentOf(item), ...blocked.map((t) => t.assigneeAgentId)].filter((a): a is string => !!a);
    rows.push({
      item,
      issueId,
      kicker: kickerOf(item),
      askedAt: item.sourceKind === "review" ? item.updatedAt : item.createdAt,
      question: questionOf(item),
      holds: [...new Set(holds)],
      blockedIds: blocked.map((t) => t.id),
    });
  }
  return rows.sort((a, b) => ms(a.askedAt) - ms(b.askedAt));
}

// ---------------------------------------------------------------- runs

/** The newest sign of life of a run: its newest event, output, or its start. */
export function lastSignOf(run: CcRun): number {
  const t = Math.max(ms(run.lastEventAt) || 0, ms(run.lastOutputAt) || 0, ms(run.startedAt) || 0);
  return t || NaN;
}

/** True when a live run has shown nothing for more than `QUIET_MIN_MS`. */
export function quiet(run: CcRun, now: number): boolean {
  const t = lastSignOf(run);
  return Number.isFinite(t) && now - t > QUIET_MIN_MS;
}

export type StuckRow =
  | { kind: "fail"; id: string; item: AttentionItem; issueId: string | null; agentId: string | null; at: string; text: string }
  | { kind: "quiet"; id: string; run: CcRun; issueId: string | null; agentId: string; since: number };

/** "Stuck or failed": runs whose retries ran out, then quiet runs. */
export function stuckOf(data: CommandCenterData, now: number): StuckRow[] {
  const fails: StuckRow[] = data.attention.filter((i) => i.sourceKind === "failed_run").map((item) => {
    const d = item.detail as Record<string, unknown> | null;
    return { kind: "fail", id: item.id, item, issueId: issueOf(item), agentId: str(meta(item).agentId), at: item.activityAt, text: str(d?.failureReasonExcerpt) ?? item.whyNow };
  });
  const quiets: StuckRow[] = data.runs.filter((r) => quiet(r, now)).map((run) => ({ kind: "quiet", id: run.id, run, issueId: run.issueId, agentId: run.agentId, since: lastSignOf(run) }));
  return [...fails, ...quiets];
}

export type HeaderCounts = { live: number; idle: string[]; needs: number; failed: number; doneToday: number };

export function headerCounts(data: CommandCenterData, now: number): HeaderCounts {
  const busy = new Set(data.runs.map((r) => r.agentId));
  const today = localDay(now);
  return {
    live: data.runs.length,
    idle: data.agents.filter((a) => !busy.has(a.id)).map((a) => a.name),
    needs: needsOf(data).length,
    failed: data.attention.filter((i) => i.sourceKind === "failed_run").length,
    doneToday: data.tasks.filter((t) => t.status === "done" && t.completedAt && localDay(t.completedAt) === today).length,
  };
}

// ---------------------------------------------------------------- task state

export type TaskKind = "need" | "fail" | "quiet" | "live" | "open" | "done";
/** Worst first: what needs you, then a failed run, a quiet run, live work, open, done. */
export const RANK: Record<TaskKind, number> = { need: 0, fail: 1, quiet: 2, live: 3, open: 4, done: 5 };

/** Per-task lookups the views use on every render. Build once per render with `taskState`. */
export type TaskState = { kindOf: (id: string) => TaskKind; runOf: (id: string) => CcRun | undefined; needOf: (id: string) => NeedRow | undefined };

export function taskState(data: CommandCenterData, now: number): TaskState {
  const needs = needsOf(data), fails = stuckOf(data, now).filter((s) => s.kind === "fail");
  const status = new Map(data.tasks.map((t) => [t.id, t.status]));
  const runOf = (id: string) => data.runs.filter((r) => r.issueId === id).sort((a, b) => ms(b.startedAt) - ms(a.startedAt))[0];
  const needOf = (id: string) => needs.find((n) => n.issueId === id);
  return {
    runOf,
    needOf,
    kindOf: (id) => {
      if (needOf(id)) return "need";
      const run = runOf(id);
      if (run) return quiet(run, now) ? "quiet" : "live";
      if (fails.some((f) => f.issueId === id)) return "fail";
      return status.get(id) === "done" ? "done" : "open";
    },
  };
}

/** Where the Close-up goes with no task in the URL: the oldest need, else a failed run, a quiet run, a live run, else the first cluster. */
export function topTask(data: CommandCenterData, now: number): string | null {
  const need = needsOf(data).find((n) => n.issueId);
  if (need) return need.issueId;
  const stuck = stuckOf(data, now);
  const fail = stuck.find((s) => s.kind === "fail" && s.issueId);
  if (fail) return fail.issueId;
  const q = stuck.find((s) => s.kind === "quiet" && s.issueId);
  if (q) return q.issueId;
  const run = data.runs.find((r) => r.issueId);
  if (run) return run.issueId;
  return clusters(data.tasks).tickets[0]?.root.id ?? data.tasks[0]?.id ?? null;
}

/** Each agent stands on the task of its newest run; with no run, on a task whose need holds it; else idle (null). */
export function agentSpots(data: CommandCenterData): Spots {
  const onMap = new Set(data.tasks.map((t) => t.id));
  const spots: Spots = Object.fromEntries(data.agents.map((a) => [a.id, null]));
  for (const n of needsOf(data)) {
    const a = n.holds[0];
    if (a && a in spots && spots[a] === null && n.issueId && onMap.has(n.issueId)) spots[a] = n.issueId;
  }
  const runs = [...data.runs].sort((a, b) => (a.startedAt ?? "").localeCompare(b.startedAt ?? ""));
  for (const r of runs) if (r.issueId && onMap.has(r.issueId) && r.agentId in spots) spots[r.agentId] = r.issueId;
  return spots;
}

/** The fields `pickTasks` reads: a compact issue from the list, or a test row. */
export type PickRow = { id: string; status: string; parentId: string | null; completedAt: Date | string | null };

/**
 * The tasks the map shows. A tree is on the map when any task in it is open, was done today, or is `pin`ned
 * (a need or failed run is on it). Each such task comes with its parents, and every done task under a kept
 * task comes too, at any depth and whatever day it was done, so a ring shows all its done children and
 * "n of m done" is right. A cancelled task, and what is under it, shows only when pinned. Used by the page.
 */
export function pickTasks<T extends PickRow>(issues: T[], now: number, pin: Set<string>): T[] {
  const today = localDay(now);
  const byId = new Map(issues.map((i) => [i.id, i]));
  const keep = new Map<string, T>();
  for (const i of issues) {
    const open = i.status !== "done" && i.status !== "cancelled";
    const doneToday = i.status === "done" && i.completedAt && localDay(new Date(i.completedAt).getTime()) === today;
    if (!open && !doneToday && !pin.has(i.id)) continue;
    for (let cur: T | undefined = i; cur && !keep.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) keep.set(cur.id, cur);
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const i of issues) if (i.status === "done" && !keep.has(i.id) && i.parentId && keep.has(i.parentId)) { keep.set(i.id, i); grew = true; }
  }
  return [...keep.values()];
}

// ---------------------------------------------------------------- clusters and the Overview grid

export type Cluster = { root: CcTask; kids: CcTask[] };

/**
 * Top-level tasks with every task under them. A top-level task with nothing under it is "lone".
 * Clusters and lone tasks run open first, then by number (mock `tickets()`, `PARKED` before `LONE_DONE`); kids by number.
 */
export function clusters(tasks: CcTask[]): { tickets: Cluster[]; lone: CcTask[] } {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const rootOf = (t: CcTask) => {
    let cur = t;
    const seen = new Set<string>();
    while (cur.parentId && byId.has(cur.parentId) && !seen.has(cur.id)) { seen.add(cur.id); cur = byId.get(cur.parentId)!; }
    return cur;
  };
  const groups = new Map<string, Cluster>();
  for (const t of [...tasks].sort(byNumber)) {
    const root = rootOf(t);
    if (!groups.has(root.id)) groups.set(root.id, { root, kids: [] });
    if (root.id !== t.id) groups.get(root.id)!.kids.push(t);
  }
  const all = [...groups.values()];
  const open = (c: Cluster) => (c.root.status !== "done" ? 1 : 0);
  return {
    tickets: all.filter((c) => c.kids.length).sort((a, b) => open(b) - open(a) || byNumber(a.root, b.root)),
    lone: all.filter((c) => !c.kids.length).map((c) => c.root).sort((a, b) => (a.status === "done" ? 1 : 0) - (b.status === "done" ? 1 : 0) || byNumber(a, b)),
  };
}

/** How big a child dot is: a task with a run or a need is big; a failed one medium; a done one a small dot. */
export type KidSize = "big" | "fail" | "open" | "done";
export type KidSpot = { id: string; x: number; y: number; d: number };
export type ClusterSpot = {
  id: string;
  /** The grid cell. */
  x: number; y: number; w: number; h: number;
  /** The centre of the top-level ring, its radius (`pr`), the token size (`ts`), the scale (`s`), the caption's offset under the centre. */
  cx: number; cy: number; pr: number; ts: number; s: number; capY: number;
  kids: KidSpot[];
};
export type LoneSpot = { id: string; x: number; y: number };
export type OverviewLayout = { clusters: ClusterSpot[]; lone: LoneSpot[]; w: number; h: number; phone: boolean };
export type OverviewInput = { id: string; needHere: boolean; kids: { id: string; size: KidSize }[] };

/** The narrowest cell of the Overview and Tasks grids. Narrower, rings and lone tasks overlap (the mock's 4 fixed columns did at 1024 px). */
export const CELL_MIN_WIDTH = 210;
/** How many columns the Overview and Tasks grids use on a map this wide: as many cells of `CELL_MIN_WIDTH` as fit, 1 to 4. */
export function columnsFor(width: number): number {
  return Math.min(4, Math.max(1, Math.floor(width / CELL_MIN_WIDTH)));
}

/**
 * The Overview grid (mock `layoutAll` + `overview`). Desktop: `columnsFor(width)` columns (4 on a wide map),
 * rows half the map high, the lone tasks in the next free cell; more rows scroll. Phone (≤ 860 px): 2 columns of
 * fixed height that scroll, lone tasks under them.
 * `phone` is the window's width test, not the map's (mock `innerWidth <= 860`); it defaults to the map's width.
 * Children sit on a 270° arc with the foot of the ring left free for the caption; each row of cells shares
 * one caption line so captions line up. When they do not fit the arc, done dots pack closer and smaller,
 * so a ring with many done children stays in its cell.
 */
/** Room (px) left and right of the desktop Overview grid, for the glow of a waiting or live token. */
const EDGE_PAD = 24;

export function overviewLayout(input: OverviewInput[], lone: string[], width: number, height: number, phone = width <= PHONE_MAX_WIDTH): OverviewLayout {
  const W = Math.max(width, 1);
  const size = (R: number) => (R >= 84 ? 1 : R >= 66 ? 0.86 : 0.74);
  type Cell = { item: OverviewInput; x: number; y: number; w: number; h: number; R: number };
  const cells: Cell[] = [];
  let bottom: { y: number; x0: number; x1: number; per: number };
  let H: number;
  if (phone) {
    const cw = W / 2, R = 58, ch = 214;
    let y = 4;
    input.forEach((item, i) => cells.push({ item, x: (i % 2) * cw, y: y + Math.floor(i / 2) * ch, w: cw, h: ch, R }));
    y += Math.ceil(input.length / 2) * ch;
    bottom = { y: y + 6, x0: 16, x1: W - 16, per: 4 };
    H = y + (lone.length ? 34 + Math.ceil(lone.length / 4) * 62 : 0) + 24;
  } else {
    const gridH = Math.max(height, 480) - 62; // room under the grid for the zoom bar
    // EDGE_PAD keeps the glow of a token on the outer columns inside the map, which clips at its edges.
    const cols = columnsFor(W), cw = (W - 2 * EDGE_PAD) / cols, ch = gridH / 2;
    const R = Math.max(56, Math.min(cw / 2 - 34, (ch - 150) / 1.71, 88));
    input.forEach((item, i) => cells.push({ item, x: EDGE_PAD + (i % cols) * cw, y: Math.floor(i / cols) * ch, w: cw, h: ch, R }));
    const i = input.length, sx = EDGE_PAD + (i % cols) * cw, sy = Math.floor(i / cols) * ch;
    bottom = { y: sy + (ch - 124) / 2, x0: sx + 14, x1: sx + cw - 14, per: 4 };
    H = Math.max(gridH + 62, (Math.floor(i / cols) + 1) * ch + 62);
  }

  type Placed = Cell & { s: number; ts: number; pr: number; R2: number; kids: (KidSpot & { dx: number; dy: number })[]; low: number; up: number; capH: number };
  const rows = new Map<string, { low: number; up: number }>();
  const placed: Placed[] = cells.map((c) => {
    const s = size(c.R), ts = Math.round(32 * s), pr = ts;
    const kids = c.item.kids.map((k) => {
      const d = k.size === "big" ? ts + 18 : Math.round((k.size === "fail" ? 40 : k.size === "done" ? 14 : 30) * s);
      return { id: k.id, d, w: d + 14 * s, done: k.size === "done" };
    });
    let total = kids.reduce((n, q) => n + q.w, 0);
    // Many done children: pack their dots closer and smaller (6 px apart, 4 px wide at least) instead of
    // growing the ring past its cell. Only other children still grow it.
    const room = 1.5 * Math.PI * c.R, doneW = kids.reduce((n, q) => n + (q.done ? q.w : 0), 0);
    if (total > room && doneW) {
      const f = Math.max(0, room - (total - doneW)) / doneW;
      for (const q of kids) if (q.done) { q.w = Math.max(6, q.w * f); q.d = Math.max(4, Math.min(q.d, Math.round(q.w * 0.6))); }
      total = kids.reduce((n, q) => n + q.w, 0);
    }
    const R2 = total ? Math.max(c.R, total / (1.5 * Math.PI)) : c.R;
    let acc = 0, low = pr + 9 + (c.item.needHere ? 28 : 0);
    const spots = kids.map((q) => {
      const ang = ((-225 + (270 * (acc + q.w / 2)) / total) * Math.PI) / 180;
      acc += q.w;
      const dx = Math.cos(ang) * R2, dy = Math.sin(ang) * R2;
      low = Math.max(low, dy + q.d / 2);
      return { id: q.id, d: q.d, dx, dy, x: 0, y: 0 };
    });
    const row = `${Math.round(c.y)}:${Math.round(c.R)}`;
    const r = rows.get(row) ?? { low: 0, up: 0 };
    const p: Placed = { ...c, s, ts, pr, R2, kids: spots, low: low + 10, up: Math.max(R2 + (ts + 18) / 2 + 8, pr + ts + 26), capH: s < 0.8 ? 34 : 52 };
    r.low = Math.max(r.low, p.low);
    r.up = Math.max(r.up, p.up);
    rows.set(row, r);
    return p;
  });

  const out: ClusterSpot[] = placed.map((p) => {
    const r = rows.get(`${Math.round(p.y)}:${Math.round(p.R)}`)!;
    const cx = p.x + p.w / 2;
    const cy = p.y + Math.max(6, (p.h - (r.up + r.low + p.capH)) / 2) + r.up;
    return {
      id: p.item.id, x: p.x, y: p.y, w: p.w, h: p.h, cx, cy, pr: p.pr, ts: p.ts, s: p.s, capY: r.low,
      kids: p.kids.map((k) => ({ id: k.id, d: k.d, x: cx + k.dx, y: cy + k.dy })),
    };
  });
  const stepX = (bottom.x1 - bottom.x0) / bottom.per;
  const loneSpots = lone.map((id, i) => ({ id, x: bottom.x0 + stepX * ((i % bottom.per) + 0.5), y: bottom.y + 28 + Math.floor(i / bottom.per) * 62 }));
  return { clusters: out, lone: loneSpots, w: W, h: H, phone };
}

/** Children-done ring: how many of a cluster's tasks are done. */
export function doneOf(c: Cluster): { done: number; all: number } {
  return { done: c.kids.filter((k) => k.status === "done").length, all: c.kids.length };
}

// ---------------------------------------------------------------- the Tasks cards

/** True for a task shown as open work: not done, and not cancelled unless something is still on it. Tasks cards and the Close-up. */
export function isOpenRow(t: CcTask, kindOf: TaskState["kindOf"]): boolean {
  const kind = kindOf(t.id);
  return RANK[kind] < RANK.open || (kind === "open" && t.status !== "cancelled");
}

/** How many task rows a Tasks card shows before "+N more open". */
export const CARD_ROWS_MAX = 4;
export type CardRows = { rows: string[]; more: number; done: number; all: number };

/**
 * One Tasks card (mock `mates` + `cards`): the cluster's open tasks, worst first (`RANK`), then by number,
 * at most `CARD_ROWS_MAX`. The top-level task gets a row only when it needs you, its run failed, or it has a run.
 * A cancelled child gets no row unless something is still on it. `more` feeds "+N more open", `done` the "n done"
 * fold, `all` the "all n tasks" link. Used by TaskCards.
 */
export function cardRows(c: Cluster, kindOf: TaskState["kindOf"]): CardRows {
  const rootKind = kindOf(c.root.id);
  const kids = c.kids.filter((t) => isOpenRow(t, kindOf));
  const ids = [...(RANK[rootKind] < RANK.open ? [c.root.id] : []), ...kids.map((t) => t.id)];
  ids.sort((a, b) => RANK[kindOf(a)] - RANK[kindOf(b)]);
  return { rows: ids.slice(0, CARD_ROWS_MAX), more: Math.max(0, ids.length - CARD_ROWS_MAX), ...doneOf(c) };
}

/** The FP number, only when the title starts with `FP-<digits>`. */
export function fpOf(title: string): string | null {
  return /^FP-\d+/.exec(title)?.[0] ?? null;
}
/** The title without a leading `FP-<digits>:`, as the Overview caption shows it. */
export function bareTitle(title: string): string {
  return title.replace(/^FP-\d+:\s*/, "");
}

// ---------------------------------------------------------------- the Close-up

/** How many "Earlier today" rows show before "n more before that": 4 on a big screen, 3 on a phone (mock). */
export const PAST_ROWS = { desk: 4, phone: 3 } as const;
export type PastRow = { at: number; kind: "run"; run: CcPastRun } | { at: number; kind: "done"; task: CcTask };

/**
 * "Earlier today on this task" (mock `past`): the task's runs that finished today (placed at their start), and its
 * child tasks done today, oldest first. Only the newest `shown` rows come back; `more` counts the rest. Used by CloseUp.
 */
export function earlierToday(runs: CcPastRun[], tasks: CcTask[], issueId: string, now: number, shown: number = PAST_ROWS.desk): { rows: PastRow[]; more: number } {
  const today = localDay(now);
  const isToday = (t: number) => Number.isFinite(t) && t <= now && localDay(t) === today;
  // A run is placed at its start, as in the mock; it counts once it has finished today.
  const all: PastRow[] = [
    ...runs.filter((r) => r.issueId === issueId && isToday(ms(r.finishedAt))).map((run) => ({ at: ms(run.startedAt) || ms(run.finishedAt), kind: "run" as const, run })),
    ...tasks.filter((t) => t.parentId === issueId && t.status === "done" && isToday(ms(t.completedAt))).map((task) => ({ at: ms(task.completedAt), kind: "done" as const, task })),
  ];
  all.sort((a, b) => a.at - b.at);
  const rows = all.slice(Math.max(0, all.length - shown));
  return { rows, more: all.length - rows.length };
}

/** The Gate 1 review that holds a task: on the task itself, or on one of its open `Fixes` child tasks (mock `flowLine`). */
export function gateOf(data: CommandCenterData, needs: NeedRow[], issueId: string): NeedRow | null {
  const fixes = new Set(data.tasks.filter((t) => t.parentId === issueId && /^Fixes/.test(t.title) && t.status !== "done").map((t) => t.id));
  return needs.find((n) => n.item.sourceKind === "review" && reviewKind(n.item) === "Gate 1" && n.issueId && (n.issueId === issueId || fixes.has(n.issueId))) ?? null;
}

// ---------------------------------------------------------------- time text (mock `CC.span`, `CC.mins`, `CC.fmt`)

const pad2 = (n: number) => String(n).padStart(2, "0");
const DAY_MS = 86_400_000;
/** A span of a day or more in words: "3 d 04 h". */
const daysText = (ms: number) => `${Math.floor(ms / DAY_MS)} d ${pad2(Math.floor((ms % DAY_MS) / 3_600_000))} h`;
/** A span as m:ss or h:mm:ss, like the page's timers; a day or more as "3 d 04 h". */
export function spanText(ms: number): string {
  if (ms >= DAY_MS) return daysText(ms);
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = pad2(sec % 60);
  return h ? `${h}:${pad2(m)}:${s}` : `${m}:${s}`;
}
/** A span in words: "42 min", "1 h 05", "3 d 04 h". */
export function minsText(ms: number): string {
  if (ms >= DAY_MS) return daysText(ms);
  const m = Math.round(Math.max(0, ms) / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad2(m % 60)}`;
}
/** A time as HH:MM in the browser's time zone. */
export function hhmm(t: string | number): string {
  const d = new Date(t);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
/** The browser's short time zone name, such as "CST". */
export function zoneName(t: number): string {
  return new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(t).find((p) => p.type === "timeZoneName")?.value ?? "";
}

// ---------------------------------------------------------------- the day

/** The activity actions the day view reads. Changing it changes the page's one activity call. */
export const DAY_ACTIONS = [
  "issue.thread_interaction_created",
  "issue.thread_interaction_answered",
  "issue.thread_interaction_accepted",
  "issue.thread_interaction_rejected",
  "issue.updated",
];
/** Rows one activity read returns (the route's maximum). */
export const DAY_ACTIVITY_LIMIT = 500;

/** Midnight of `now`'s day in the browser's time zone, in ms. */
export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** The time "Since you left" counts from: the stored time when it is today, else null (a first visit, or a time from an earlier day). */
export function sinceOf(leftAt: number | null, now: number): number | null {
  return leftAt !== null && Number.isFinite(leftAt) && leftAt >= startOfDay(now) && leftAt <= now ? leftAt : null;
}

export type DayRow = {
  id: string;
  kind: "done" | "sentback" | "failed" | "answered" | "asked";
  at: number;
  issueId: string | null;
  agentId: string | null;
  /** Who did it: "you" for a person (the board), "agent" for an agent (see `agentId`), else "other". */
  by: "you" | "agent" | "other";
  /** answered: "answered", "accepted", or "rejected". */
  verb?: string;
  /** asked and answered: what the card was ("a question", "a confirmation", ...). */
  what?: string;
  /** answered: how long the card waited; null when it was asked before today; undefined when the list was cut, so it is not known. */
  waitedMs?: number | null;
};

const CARD_KINDS: Record<string, string> = { ask_user_questions: "a question", request_confirmation: "a confirmation", suggest_tasks: "suggested tasks" };
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);

/** An `issue.updated` row whose review stage just decided "changes requested": a send-back. */
export function isSendBack(row: CcActivity): boolean {
  if (row.action !== "issue.updated") return false;
  const change = obj(obj(obj(row.details)?.changes)?.executionState);
  const to = obj(change?.to), from = obj(change?.from);
  return to?.lastDecisionOutcome === "changes_requested" && !!to.lastDecisionId && to.lastDecisionId !== from?.lastDecisionId;
}

/**
 * The day so far, newest first: tasks done today (compact list), failed runs today (`past`), and from today's
 * activity rows, send-backs, cards asked, and cards answered with how long each waited (asked and answered
 * rows are paired by `details.interactionId`).
 */
export function dayRows(data: CommandCenterData, now: number): DayRow[] {
  const from = startOfDay(now);
  const rows: DayRow[] = [];
  for (const t of data.tasks) {
    const at = ms(t.completedAt);
    if (t.status === "done" && at >= from) rows.push({ id: `done:${t.id}`, kind: "done", at, issueId: t.id, agentId: t.assigneeAgentId, by: t.assigneeAgentId ? "agent" : "other" });
  }
  for (const r of data.past) {
    const at = ms(r.finishedAt);
    if ((r.status === "failed" || r.status === "timed_out") && at >= from) rows.push({ id: `failed:${r.id}`, kind: "failed", at, issueId: r.issueId, agentId: r.agentId, by: "agent" });
  }
  const activity = data.activity ?? [];
  const askedAt = new Map<string, number>();
  for (const a of activity) {
    const iid = str(a.details?.interactionId);
    if (a.action === "issue.thread_interaction_created" && iid) askedAt.set(iid, ms(a.createdAt));
  }
  for (const a of activity) {
    const at = ms(a.createdAt);
    if (!(at >= from)) continue;
    const by = a.actorType === "user" ? "you" : a.actorType === "agent" ? "agent" : "other";
    const agentId = a.actorType === "agent" ? a.actorId : null;
    const kindName = str(a.details?.interactionKind);
    const what = kindName ? CARD_KINDS[kindName] ?? kindName.replace(/_/g, " ") : "a card";
    const verb = a.action.startsWith("issue.thread_interaction_") ? a.action.slice("issue.thread_interaction_".length) : "";
    if (isSendBack(a)) rows.push({ id: a.id, kind: "sentback", at, issueId: a.entityId, agentId, by });
    else if (verb === "created") rows.push({ id: a.id, kind: "asked", at, issueId: a.entityId, agentId, by, what });
    else if (verb === "answered" || verb === "accepted" || verb === "rejected") {
      const asked = askedAt.get(str(a.details?.interactionId) ?? "");
      // Not found in a cut list: the ask may be earlier today, so the row says nothing about it.
      const waitedMs = asked !== undefined ? at - asked : data.activityCut ? undefined : null;
      rows.push({ id: a.id, kind: "answered", at, issueId: a.entityId, agentId, by, verb, what, waitedMs });
    }
  }
  return rows.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
}

export type SinceCounts = {
  /** The time counted from: the "Since you left" time, or midnight when there is none. */
  from: number;
  /** True when it is the stored "Since you left" time. */
  left: boolean;
  done: number;
  sentBack: number;
  /** True when the activity read was cut after `from`, so `sentBack` may be short. */
  cut: boolean;
};

/** The header line's numbers: tasks done and send-backs at or after the since time (midnight when null). */
export function sinceCounts(rows: DayRow[], since: number | null, now: number, data: CommandCenterData): SinceCounts {
  const from = since ?? startOfDay(now);
  const after = rows.filter((r) => r.at >= from);
  const oldest = data.activity?.length ? Math.min(...data.activity.map((a) => ms(a.createdAt))) : NaN;
  return {
    from,
    left: since !== null,
    done: after.filter((r) => r.kind === "done").length,
    sentBack: after.filter((r) => r.kind === "sentback").length,
    cut: !!data.activityCut && oldest > from,
  };
}
