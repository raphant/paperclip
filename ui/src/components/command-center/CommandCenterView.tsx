import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DayView } from "./DayView";
import { AgentAvatar } from "../AgentAvatar";
import { CloseUp } from "./CloseUp";
import { Dock } from "./Dock";
import type { Handoff } from "./handoff";
import { Header, SinceLine, sinceText } from "./Header";
import type { CloseUpActions } from "./NeedCard";
import { agentSpots, columnsFor, dayRows, headerCounts, hhmm, needKey, needsOf, PHONE_MAX_WIDTH, stuckKey, sinceCounts, sinceOf, stuckOf, taskOfItem, taskState, topTask, type CcAgent, type CommandCenterData } from "./model";
import { OverviewGrid } from "./OverviewGrid";
import { TaskCards } from "./TaskCards";
import "./command-center.css";

/*
 * The Command center page body: header, the Needs you dock, and one of three levels, Overview, Tasks,
 * or Close-up (picked mock, `map.html`). The level and the open task come from the caller (the page keeps
 * them in the URL as `?z=` and `?o=`), and every change goes back through `onNavigate`, so the view holds
 * no route state. Zoom bar `−`/`+` and the `+ = -` keys step one level; Esc at the Close-up goes back
 * to the level you came from, as does its "‹ Tasks" / "‹ Overview" link (a phone has no Esc, so touch screens
 * get no key hint); Esc or 0 elsewhere goes to the Overview. `now` (ms) is the caller's tick.
 * Overview draws OverviewGrid, Tasks draws TaskCards, Close-up draws CloseUp, whose answer, steer, and Retry
 * go through `actions` (the page's API calls, or the story's fakes). On a phone the Close-up hides the dock.
 * The header's since line ("Since you left at HH:MM", from `leftAt`, the caller's stored time) opens the day view,
 * `?z=day`, which goes back like the Close-up. The level you came from is state, so the back link, its Esc hint,
 * and Esc always name the same view.
 * Used by pages/CommandCenter.tsx (real data) and the command-center-redesign story (fixture data).
 */

export type Level = "overview" | "tasks" | "close" | "day";
/** The zoom steps; the day view is not one of them. */
const LEVELS: Level[] = ["overview", "tasks", "close"];
const NAMES: Record<Level, string> = { overview: "Overview", tasks: "Tasks", close: "Close-up", day: "The day" };
const HANDOFF_SHOW_MS = 10_000;

function useWidth() {
  const [w, setW] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth));
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return w;
}

function HandoffBanner({ h, agents, identifierOf }: { h: Handoff; agents: Map<string, CcAgent>; identifierOf: (id: string) => string }) {
  const from = agents.get(h.fromAgentId), to = agents.get(h.toAgentId);
  return (
    <div className="cc-banner" data-testid="cc-handoff">
      <span className="t">{hhmm(h.at)}</span>
      <AgentAvatar agent={from} appearance={from?.appearance} icon={from?.icon} name={from?.name} size={16} pose="success" />
      <span>{from?.name ?? "An agent"} is done<span className="long"> with</span> <span className="cc-mono">{identifierOf(h.fromIssueId)}</span></span>
      <span className="ar">→</span>
      <AgentAvatar agent={to} appearance={to?.appearance} icon={to?.icon} name={to?.name} size={16} pose="working" />
      <span>{to?.name ?? "An agent"} starts <span className="cc-mono">{identifierOf(h.toIssueId)}</span></span>
    </div>
  );
}

export function CommandCenterView({ data, now, leftAt, level, openId, onNavigate, handoff, actions }: {
  data: CommandCenterData;
  now: number;
  /** The stored "Since you left" time (ms), or null: a first visit, or storage blocked. */
  leftAt: number | null;
  level: Level;
  /** The open task's id at the Close-up; null opens `topTask`. */
  openId: string | null;
  onNavigate: (level: Level, openId: string | null) => void;
  handoff: Handoff | null;
  actions: CloseUpActions;
}) {
  const task = useMemo(() => new Map(data.tasks.map((t) => [t.id, t])), [data.tasks]);
  const agents = useMemo(() => new Map(data.agents.map((a) => [a.id, a])), [data.agents]);
  // A task off the map still has its identifier on the attention item that names it.
  const itemIds = useMemo(() => new Map(data.attention.map(taskOfItem).filter((t) => !!t).map((t) => [t!.id, t!.identifier])), [data.attention]);
  const identifierOf = (id: string | null) => (id ? task.get(id)?.identifier ?? itemIds.get(id) ?? id.slice(0, 8) : "");
  const needs = useMemo(() => needsOf(data), [data]);
  // On a phone the dock shows one row until opened ("+N more", or the header's needs and failed buttons).
  const [dockAll, setDockAll] = useState(false);
  // A phone hides the dock in the Close-up and the day view, so there the header's counts go to the Overview with the list open.
  const showDockList = () => (level === "close" || level === "day" ? (setDockAll(true), go("overview")) : setDockAll((v) => !v));
  const stuck = stuckOf(data, now);
  const counts = headerCounts(data, now);
  const state = taskState(data, now);
  const spots = useMemo(() => agentSpots(data), [data]);
  const open = level === "close" ? openId ?? topTask(data, now) : openId;
  const day = useMemo(() => dayRows(data, now), [data, now]);
  const since = data.activity ? sinceCounts(day, sinceOf(leftAt, now), now, data) : null;
  // The header's line to the day view: the since counts, or, when today's activity could not be read, that fact.
  const sinceLabel = since ? sinceText(since) : data.activityFailed ? "Today's activity could not be read →" : null;
  // With the activity read failed, the day view still shows tasks done and failed runs, counted from midnight.
  const dayCounts = since ?? (data.activityFailed ? sinceCounts(day, null, now, data) : null);
  const oldestRead = data.activityCut && data.activity?.length ? Math.min(...data.activity.map((a) => Date.parse(a.createdAt))) : null;

  // Back from the Close-up or the day view goes to the map level you came from (Overview on a fresh load).
  const [from, setFrom] = useState<"overview" | "tasks">(level === "tasks" ? "tasks" : "overview");
  useEffect(() => { if (level === "overview" || level === "tasks") setFrom(level); }, [level]);
  const away = level === "close" || level === "day";
  const go = (l: Level, id: string | null = openId) => onNavigate(l, id);
  const openTask = (id: string) => go("close", id);
  const step = (d: 1 | -1) => {
    const i = LEVELS.indexOf(level === "day" ? from : level), next = LEVELS[Math.min(2, Math.max(0, i + d))]!;
    if (next !== level) go(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A dialog, menu, or list box that handles the key (Radix calls preventDefault on the Escape that closes it) keeps the level.
      if (e.defaultPrevented) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog], [role=menu], [role=listbox]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "+" || e.key === "=") step(1);
      else if (e.key === "-") step(-1);
      else if (e.key === "Escape" && away) go(from);
      else if (e.key === "Escape" || e.key === "0") go("overview");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The size of the map's scroll box (less its scroll bar), and where idle tokens wait: above the map, under the header's idle chip.
  const winW = useWidth();
  const phone = winW <= PHONE_MAX_WIDTH;
  const scrollRef = useRef<HTMLDivElement>(null);
  const idleRef = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0, gateX: 60 });
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const m = el.getBoundingClientRect(), chip = idleRef.current?.getBoundingClientRect();
      const w = el.clientWidth, h = el.clientHeight;
      const gateX = chip && chip.width ? Math.max(24, chip.left + chip.width / 2 - m.left) : 60;
      setBox((b) => (b.w === w && b.h === h && b.gateX === gateX ? b : { w, h, gateX }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [level]);

  const showHandoff = handoff && now - handoff.at < HANDOFF_SHOW_MS && task.has(handoff.fromIssueId) && task.has(handoff.toIssueId);
  const backName = from === "tasks" ? "Tasks" : "Overview";
  const hint = away ? <span className="cc-keys">Esc goes back to {from === "tasks" ? "Tasks" : "the Overview"}</span> : level === "overview" ? "Tap a task for its close-up" : "Tap a card for its close-up";

  return (
    <div className="cc" data-testid="cc-root" data-level={level}>
      <Header counts={counts} now={now} idleRef={idleRef} since={sinceLabel} onSince={() => go("day")}
        onNeeds={() => (phone ? showDockList() : needs[0] && openTask(needKey(needs[0])))}
        onFailed={() => { if (phone) return showDockList(); const f = stuck.find((s) => s.kind === "fail"); if (f) openTask(stuckKey(f)); }} />
      {!away && <SinceLine since={sinceLabel} onSince={() => go("day")} />}
      <div className="cc-body">
        <Dock needs={needs} stuck={stuck} agents={agents} now={now} openTaskId={level === "close" ? open : null} identifierOf={identifierOf} onOpen={openTask} all={dockAll} onAll={() => setDockAll((v) => !v)} />
        <div className="cc-map" data-testid="cc-map">
          {!away && (
            <div className="cc-scroll" ref={scrollRef}>
              {level === "overview" && box.w > 0 && (
                <OverviewGrid data={data} now={now} state={state} needs={needs} spots={spots} width={box.w} height={box.h} phone={phone} gateX={box.gateX} onOpen={openTask} />
              )}
              {level === "tasks" && <TaskCards data={data} now={now} state={state} fails={stuck} spots={spots} cols={phone ? 1 : columnsFor(box.w)} onOpen={openTask} />}
              {data.tasks.length === 0 && <div className="cc-later"><div><b>No tasks yet</b>Tasks show here when an agent or a person makes one.</div></div>}
            </div>
          )}
          {level === "close" && (
            <CloseUp data={data} now={now} openId={open} state={state} needs={needs} fails={stuck} spots={spots} agents={agents} identifierOf={identifierOf}
              backName={backName} phone={phone} actions={actions} onBack={() => go(from)} onOpen={openTask} />
          )}
          {level === "day" && dayCounts && (
            <DayView rows={day} counts={dayCounts} activityFailed={!since} oldestRead={oldestRead} agents={agents} identifierOf={identifierOf} titleOf={(id) => (id ? task.get(id)?.title ?? null : null)} isOnMap={(id) => task.has(id)}
              backName={backName} onBack={() => go(from)} onOpen={openTask} />
          )}
          {level === "day" && !dayCounts && <div className="cc-later"><div><b>Reading today's activity</b>The day view shows once it is read.</div></div>}
          {showHandoff && <HandoffBanner h={handoff} agents={agents} identifierOf={identifierOf} />}
          <div className="cc-zoombar">
            <div>
              <button aria-label="Zoom out" data-testid="cc-zoom-out" onClick={() => step(-1)}>−</button>
              {LEVELS.map((l) => <button key={l} className={level === l ? "on" : ""} data-testid={`cc-level-${l}`} onClick={() => go(l)}>{NAMES[l]}</button>)}
              <button aria-label="Zoom in" data-testid="cc-zoom-in" onClick={() => step(1)}>+</button>
            </div>
            <small>{hint}</small>
          </div>
        </div>
      </div>
      {!away && (
        <div className="cc-lvsw" data-testid="cc-switch">
          {(["overview", "tasks"] as const).map((l) => <button key={l} className={level === l ? "on" : ""} onClick={() => go(l)}>{NAMES[l]}</button>)}
        </div>
      )}
    </div>
  );
}
