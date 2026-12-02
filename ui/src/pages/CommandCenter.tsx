import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Radar } from "lucide-react";
import type { HeartbeatRun } from "@paperclipai/shared";
import type { TranscriptEntry } from "../adapters";
import { activityApi } from "../api/activity";
import { agentsApi } from "../api/agents";
import { attentionApi } from "../api/attention";
import { heartbeatsApi } from "../api/heartbeats";
import { issuesApi } from "../api/issues";
import { CommandCenterView, type Level } from "../components/command-center/CommandCenterView";
import { detectHandoff, type Handoff, type RunEnd, type Spots } from "../components/command-center/handoff";
import { useLeftAt } from "../components/command-center/left-at";
import { agentSpots, pickTasks, pinnedTaskIds, DAY_ACTIONS, DAY_ACTIVITY_LIMIT, localDay, startOfDay, type CcLine, type CcPastRun, type CommandCenterData } from "../components/command-center/model";
import type { CloseUpActions } from "../components/command-center/NeedCard";
import { EmptyState } from "../components/EmptyState";
import { useLiveRunTranscripts } from "../components/transcript/useLiveRunTranscripts";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { useCompany } from "../context/CompanyContext";
import { useSearchParams } from "../lib/router";
import { queryKeys } from "../lib/queryKeys";

/*
 * /command-center: the live map of tasks and agents. Reads only what the UI already fetches: the company
 * issue list (with blockers; the newest `ISSUE_LIMIT`, plus every open task in a second read, so an old open
 * task is never missed), live runs, agents, and the whole attention feed (Needs you, failed runs).
 * Issue and run events refresh it through LiveUpdatesProvider; the attention feed polls.
 * Today's activity rows (send-backs, cards asked and answered: `DAY_ACTIONS` since midnight, at most
 * `DAY_ACTIVITY_LIMIT` rows), for the header's since line and the day view; and, only while a Close-up or the
 * day view is open, the company's run list (for "Earlier today" and failed runs). These two reads are big, so
 * their keys sit under "command-center", outside the prefixes LiveUpdatesProvider clears on every activity and
 * run event: each runs at most once per `DAY_POLL_MS`. The activity read also runs after a card or decision
 * answer made here (`actions.refreshDay`), the run list after a Retry (`actions.retry`). An approval answer
 * re-reads neither: it logs only `approval.*` rows, which the day view does not list. A steer is a comment,
 * which neither read lists. A task with a need or a failed run stays on the map (`pinnedTaskIds`) even when it
 * is done before today or cancelled. On a review card: the task's comments.
 * The Close-up's answer, steer, and Retry call the API through `actions`.
 * The level and the open task live in the URL: `?z=overview|tasks|close|day&o=<identifier>`.
 * The "Since you left" time is kept per device (`useLeftAt`).
 */

const ISSUE_LIMIT = 500;
/** Every open status, for the second issue read: the first is capped and can miss old open tasks. */
const OPEN_STATUSES = "backlog,todo,in_progress,in_review,blocked";
/** The server's list cap (`ISSUE_LIST_MAX_LIMIT`). */
const OPEN_LIMIT = 1000;
const TRANSCRIPT_POLL_MS = 15_000;
const TRANSCRIPT_READ_BYTES = 64_000;
const TRANSCRIPT_CHUNKS = 40;
const LEVELS = new Set<Level>(["overview", "tasks", "close", "day"]);
const DAY_POLL_MS = 60_000;
const PAST_RUN_LIMIT = 1000;
const iso = (d: string | Date | null | undefined) => (d ? new Date(d).toISOString() : null);
const FINISHED = new Set(["succeeded", "failed", "timed_out", "cancelled"]);

/** Finished runs as the Close-up's "Earlier today" reads them. */
function toPast(runs: HeartbeatRun[]): CcPastRun[] {
  return runs.filter((r) => FINISHED.has(r.status) && r.finishedAt).map((r) => {
    const issueId = (r.contextSnapshot as Record<string, unknown> | null)?.issueId;
    return { id: r.id, agentId: r.agentId, issueId: typeof issueId === "string" ? issueId : null, status: r.status, startedAt: iso(r.startedAt), finishedAt: iso(r.finishedAt) };
  });
}

function shortInput(input: unknown): string {
  if (input && typeof input === "object") {
    const o = input as Record<string, unknown>;
    for (const key of ["command", "file_path", "path", "pattern", "url", "query", "description"]) if (typeof o[key] === "string") return o[key] as string;
  }
  return typeof input === "string" ? input : "";
}

/** A transcript as the short lines the page shows: thoughts, tool calls, the first line of each output, and what you typed. */
function toLines(entries: TranscriptEntry[]): CcLine[] {
  const lines: CcLine[] = [];
  for (const e of entries) {
    if ((e.kind === "assistant" || e.kind === "thinking") && e.text.trim()) lines.push({ kind: "thought", text: e.text.trim().split("\n")[0]! });
    else if (e.kind === "user" && e.text.trim()) lines.push({ kind: "you", text: e.text.trim().split("\n")[0]! });
    else if (e.kind === "tool_call") lines.push({ kind: "tool", text: `${e.name} ${shortInput(e.input)}`.trim() });
    else if (e.kind === "tool_result" && e.content.trim()) lines.push({ kind: "out", text: e.content.trim().split("\n")[0]! });
    else if (e.kind === "stdout" && e.text.trim()) lines.push({ kind: "out", text: e.text.trim().split("\n")[0]! });
  }
  return lines;
}

export function CommandCenter() {
  const { selectedCompanyId: companyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  useEffect(() => setBreadcrumbs([{ label: "Command center" }]), [setBreadcrumbs]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const issues = useQuery({
    queryKey: [...queryKeys.issues.list(companyId!), "command-center"],
    queryFn: () => issuesApi.listCompact(companyId!, { limit: ISSUE_LIMIT, includeBlockedBy: true }),
    enabled: !!companyId,
  });
  const openIssues = useQuery({
    queryKey: [...queryKeys.issues.list(companyId!), "command-center-open"],
    queryFn: () => issuesApi.listCompact(companyId!, { status: OPEN_STATUSES, limit: OPEN_LIMIT, includeBlockedBy: true }),
    enabled: !!companyId,
  });
  // Both reads, one row per task: the open read fills in open tasks the capped read missed.
  const allIssues = useMemo(() => {
    const byId = new Map((issues.data ?? []).map((i) => [i.id, i]));
    for (const i of openIssues.data ?? []) byId.set(i.id, i);
    return [...byId.values()];
  }, [issues.data, openIssues.data]);
  const liveRuns = useQuery({
    queryKey: queryKeys.liveRuns(companyId!),
    queryFn: () => heartbeatsApi.liveRunsForCompany(companyId!),
    enabled: !!companyId,
  });
  const agents = useQuery({
    queryKey: queryKeys.agents.list(companyId!),
    queryFn: () => agentsApi.list(companyId!),
    enabled: !!companyId,
  });
  const attention = useQuery({
    queryKey: queryKeys.attention(companyId!),
    queryFn: () => attentionApi.list(companyId!),
    enabled: !!companyId,
    refetchInterval: 30_000,
  });

  // The level and the open task, in the URL so back, forward, and links work.
  const [params, setParams] = useSearchParams();
  const z = params.get("z") as Level | null;
  const level: Level = z && LEVELS.has(z) ? z : "overview";
  const pastRuns = useQuery({
    queryKey: ["command-center", companyId, "past-runs"],
    queryFn: ({ signal }) => heartbeatsApi.list(companyId!, undefined, PAST_RUN_LIMIT, { summary: true, signal }),
    enabled: !!companyId && (level === "close" || level === "day"),
    staleTime: DAY_POLL_MS,
    refetchInterval: DAY_POLL_MS,
  });
  const leftAt = useLeftAt(companyId ?? null);
  const dayStart = startOfDay(now);
  const activity = useQuery({
    queryKey: ["command-center", companyId, "day-activity", dayStart],
    queryFn: ({ signal }) => activityApi.list(companyId!, { since: new Date(dayStart).toISOString(), actions: DAY_ACTIONS, limit: DAY_ACTIVITY_LIMIT }, { signal }),
    enabled: !!companyId,
    staleTime: DAY_POLL_MS,
    refetchInterval: DAY_POLL_MS,
  });

  const running = useMemo(() => (liveRuns.data ?? []).filter((r) => r.status === "running"), [liveRuns.data]);
  const { transcriptByRun } = useLiveRunTranscripts({
    runs: running,
    companyId,
    maxChunksPerRun: TRANSCRIPT_CHUNKS,
    logPollIntervalMs: TRANSCRIPT_POLL_MS,
    logReadLimitBytes: TRANSCRIPT_READ_BYTES,
  });

  // The day only matters for "done today", so the task set rebuilds once a day, not every tick.
  const today = localDay(now);
  const data = useMemo<CommandCenterData>(() => {
    const pin = pinnedTaskIds(attention.data?.items ?? [], running.map((r) => ({ issueId: r.issueId ?? null })));
    const tasks = pickTasks(allIssues, Date.now(), pin).map((i) => ({
      id: i.id,
      identifier: i.identifier ?? i.id.slice(0, 8),
      title: i.title,
      status: i.status,
      parentId: i.parentId,
      blockedByIds: (i.blockedBy ?? []).map((b) => b.id),
      assigneeAgentId: i.assigneeAgentId,
      updatedAt: iso(i.updatedAt) ?? "",
      completedAt: iso(i.completedAt),
    }));
    return {
      tasks,
      agents: (agents.data ?? []).filter((a) => a.status !== "terminated").map((a) => ({ id: a.id, name: a.name, appearance: a.appearance ?? null, icon: a.icon ?? null })),
      runs: running.map((r) => ({
        id: r.id, agentId: r.agentId, issueId: r.issueId ?? null, startedAt: r.startedAt,
        lastEventAt: r.lastEventAt ?? null, lastOutputAt: r.lastOutputAt ?? null,
        lines: toLines(transcriptByRun.get(r.id) ?? []),
      })),
      attention: attention.data?.items ?? [],
      past: toPast(pastRuns.data ?? []),
      activity: activity.data?.map((a) => ({
        id: a.id, action: a.action, actorType: a.actorType, actorId: a.actorId, entityId: a.entityId,
        createdAt: iso(a.createdAt) ?? "", details: a.details,
      })),
      activityCut: (activity.data?.length ?? 0) >= DAY_ACTIVITY_LIMIT,
      activityFailed: activity.isError && !activity.data,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allIssues, agents.data, attention.data, running, transcriptByRun, pastRuns.data, activity.data, activity.isError, today]);

  const queryClient = useQueryClient();
  const agentMap = useMemo(() => new Map((agents.data ?? []).map((a) => [a.id, a])), [agents.data]);
  const actions = useMemo<CloseUpActions>(() => ({
    companyId: companyId ?? "",
    agentMap,
    steer: async (issueId, body) => { await issuesApi.addComment(issueId, body); },
    retry: async (agentId, runId) => {
      await agentsApi.retryFailedRun(agentId, runId, companyId!);
      void queryClient.invalidateQueries({ queryKey: queryKeys.attention(companyId!) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.liveRuns(companyId!) });
      void queryClient.invalidateQueries({ queryKey: ["command-center", companyId, "past-runs"] });
    },
    refreshDay: () => { void queryClient.invalidateQueries({ queryKey: ["command-center", companyId, "day-activity"] }); },
    lastAgentComment: async (issueId) => {
      const c = (await issuesApi.listComments(issueId, { order: "desc", limit: 50 })).find((x) => x.authorAgentId);
      return c ? { agentId: c.authorAgentId ?? null, body: c.body } : null;
    },
  }), [companyId, agentMap, queryClient]);

  // A task on the map goes in the URL by identifier; anything else a dock row opens (a task off the map, a card
  // or run with no task) goes by its id, as the Close-up looks it up.
  const o = params.get("o");
  const openId = o ? data.tasks.find((t) => t.identifier === o || t.id === o)?.id ?? o : null;
  const onNavigate = (next: Level, id: string | null) => {
    const p = new URLSearchParams(params);
    p.set("z", next);
    const ident = id ? data.tasks.find((t) => t.id === id)?.identifier ?? id : null;
    if (ident) p.set("o", ident); else p.delete("o");
    setParams(p);
  };

  // Hand-off: compare where agents stand now with the last snapshot. Newest banner only.
  const ready = issues.isSuccess && openIssues.isSuccess && liveRuns.isSuccess && agents.isSuccess;
  const spots = useMemo(() => agentSpots(data), [data]);
  const spotsKey = JSON.stringify(spots);
  const prevSpots = useRef<Spots | null>(null);
  const lastEnd = useRef<RunEnd | null>(null);
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  // Another company starts with no snapshot, so its first load is never read as a hand-off. Runs before the check below.
  useEffect(() => {
    prevSpots.current = null;
    lastEnd.current = null;
    setHandoff(null);
  }, [companyId]);
  useEffect(() => {
    if (!ready) return;
    if (prevSpots.current) {
      const r = detectHandoff(prevSpots.current, spots, lastEnd.current, Date.now());
      lastEnd.current = r.lastEnd;
      if (r.handoff) setHandoff(r.handoff);
    }
    prevSpots.current = spots;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, spotsKey]);

  if (!companyId) return <EmptyState icon={Radar} message="Select an organization to open the Command center." />;
  // From md up, <main> scrolls inside a fixed-height column, so the page fills it. On a phone the page flows with the document.
  return (
    <div className="-m-4 md:-m-6 md:h-[calc(100%+3rem)]">
      <CommandCenterView data={data} now={now} leftAt={leftAt} level={level} openId={openId} onNavigate={onNavigate} handoff={handoff} actions={actions} />
    </div>
  );
}
