import { useEffect, useMemo, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useQueryClient } from "@tanstack/react-query";
import type { IssueThreadInteraction } from "@paperclipai/shared";
import { CommandCenterView, type Level } from "../../src/components/command-center/CommandCenterView";
import { useLeftAt } from "../../src/components/command-center/left-at";
import type { CcLine, CommandCenterData } from "../../src/components/command-center/model";
import type { CloseUpActions } from "../../src/components/command-center/NeedCard";
import { genericPendingRequestConfirmationInteraction, pendingAskUserQuestionsInteraction } from "../../src/fixtures/issueThreadInteractionFixtures";
import { queryKeys } from "../../src/lib/queryKeys";
import { useOptionalCompany } from "../../src/context/CompanyContext";
import { ACTIVITY, FIXTURE, FIXTURE_ACTIVITY_FAILED, FIXTURE_HANDOFF_AFTER_MS, FIXTURE_LEFT_AT, FIXTURE_MANY_OPEN, FIXTURE_NOW, FIXTURE_OFFMAP, fixtureAfterHandoff } from "./command-center-redesign.fixtures";

/*
 * The Command center redesign (picked mock `map.html`, `?v=panel`), on the fixture day at 11:21.
 * The real page (pages/CommandCenter.tsx) and these stories render the same CommandCenterView; here the
 * level and open task are local state instead of the URL. The Overview story plays one hand-off 6 s after
 * load: the Code Reviewer finishes SEL-1370 and the Tech Lead's token walks in to SEL-687. "Tasks, many open"
 * gives SEL-1356 four more open children, so its card shows "+2 more open".
 * The grey frame stands in for the app's sidebar, top bar, and phone bottom nav, at their real sizes.
 * Like the page, a story keeps its level and open task in its own URL (`?z=` and `?o=` on iframe.html), so
 * Back, Forward, and a reload of the story page land on the same view.
 * The Close-up's actions are fakes: Answer on SEL-1302's question and on SEL-1373's confirmation (both
 * interactions are seeded; every answer call, accept, reject (with or without a revision note), respond, and
 * cancel, is answered in the page), Send adds a "You: …" line to the run, and Retry clears the failed run.
 * With `?refuse` in the frame URL, every answer and Retry is refused instead (409), so the error lines can be seen.
 * With `?keepfail`, a Retry the fake takes leaves the failed card on screen (as a slow server would), and
 * `window.ccRetries` counts the Retries sent.
 * "Since you left" is the mock's 09:40. With `?first` in the frame URL, the stories use the page's own per-device
 * store (`useLeftAt`) instead: on the fixture day that is a first visit, so the line reads "Today so far".
 * "The day" opens the day view the since line opens (`?z=day`). "The day, activity not read" is the day view when
 * the activity read failed. "Needs you, task off the map" adds SEL-1290's confirmation, whose task the task list
 * does not have: its dock row opens the Close-up with the card (seeded and answered like the others).
 */

/** SEL-1302's question, with the mock's three options (cc-data.js `NEEDS.n1`). */
const IX_QUESTION: IssueThreadInteraction = {
  ...pendingAskUserQuestionsInteraction,
  id: "ix-1302", issueId: "SEL-1302", createdByAgentId: "lead", title: "Which fix do we build?", summary: null,
  payload: {
    version: 1,
    questions: [{
      id: "fix", prompt: "FP-90114: two fixes passed Gate 1. Which one do we build?", selectionMode: "single", required: true,
      options: [
        { id: "fix-1", label: "Fix 1: Reject the value in the form when it is over the limit", description: "root fix, 1 file, matches 2 sibling screens" },
        { id: "fix-2", label: "Fix 2: Clamp the value when the service saves it", description: "guards the symptom, the form still accepts it" },
        { id: "neither", label: "Neither: Send it back for a fresh Fixes task", description: "opens Fixes (Pass 2) with your feedback" },
      ],
    }],
  },
};
/** SEL-1373's confirmation, so the other card kind stays in view. */
const IX_CONFIRM: IssueThreadInteraction = {
  ...genericPendingRequestConfirmationInteraction,
  id: "ix-1373", issueId: "SEL-1373", createdByAgentId: "planner", title: "Send the fix to Build?", summary: null,
  payload: { ...genericPendingRequestConfirmationInteraction.payload, prompt: "FP-90341: the PUT fix passed Gate 1. Send it to Build now?", acceptLabel: "Send to Build", rejectLabel: "Not yet", rejectRequiresReason: false },
};
/** SEL-1290's confirmation: its task is not in the task list (`FIXTURE_OFFMAP`). */
const IX_OFFMAP: IssueThreadInteraction = {
  ...genericPendingRequestConfirmationInteraction,
  id: "ix-1290", issueId: "SEL-1290", createdByAgentId: "lead", title: "Close the ticket?", summary: null,
  payload: { ...genericPendingRequestConfirmationInteraction.payload, prompt: "Close the old cron host ticket now?", acceptLabel: "Close it", rejectLabel: "Not yet", rejectRequiresReason: false },
};
const FAKE_IX = [IX_QUESTION, IX_CONFIRM, IX_OFFMAP];
const BRIEF = "Open item 3 is not settled: is the I/O error a disk fault or a lock held by the schedule job? Planner cites no source. Fix 1 works in both cases. Fix 2 only works for the lock.";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The fake actions and what they change: answered or retried attention items go, steered lines are added. */
function useFakes(companyId: string) {
  const queryClient = useQueryClient();
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const [said, setSaid] = useState<Record<string, CcLine[]>>({});
  // Seeded and patched during the first render: child effects (the resolver's fetch) run before this component's.
  const [restore] = useState(() => {
    for (const ix of FAKE_IX) queryClient.setQueryData(queryKeys.issues.interactions(ix.issueId), [ix]);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    const prev = window.fetch;
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      for (const ix of FAKE_IX) {
        const base = `/issues/${ix.issueId}/interactions`;
        const verb = url.match(new RegExp(`${base}/${ix.id}/(accept|reject|respond|cancel)$`))?.[1];
        if (verb) {
          await wait(300);
          if (new URLSearchParams(window.location.search).has("refuse")) {
            return new Response(JSON.stringify({ error: "This card was already answered by someone else" }), { status: 409, headers: { "Content-Type": "application/json" } });
          }
          setTimeout(() => setGone((g) => new Set(g).add(`issue_thread_interaction:${ix.id}`)), 1500);
          const status = { accept: "accepted", reject: "rejected", respond: "answered", cancel: "cancelled" }[verb];
          return json({ ...ix, status, resolvedAt: new Date(), resolvedByUserId: "board" });
        }
        if (url.endsWith(base)) return json(queryClient.getQueryData(queryKeys.issues.interactions(ix.issueId)) ?? [ix]);
      }
      return prev(input, init);
    };
    return () => { window.fetch = prev; };
  });
  useEffect(() => restore, [restore]);
  const actions = useMemo<CloseUpActions>(() => ({
    companyId,
    agentMap: new Map(),
    steer: async (issueId, body) => { await wait(300); setSaid((s) => ({ ...s, [issueId]: [...(s[issueId] ?? []), { kind: "you", text: body }] })); },
    retry: async (_agentId, runId) => {
      await wait(300);
      const q = new URLSearchParams(window.location.search);
      if (q.has("refuse")) throw new Error("The task is no longer assigned to this agent");
      (window as { ccRetries?: number }).ccRetries = ((window as { ccRetries?: number }).ccRetries ?? 0) + 1;
      if (!q.has("keepfail")) setGone((g) => new Set(g).add(`failed_run:${runId}`));
    },
    refreshDay: () => {},
    lastAgentComment: async (issueId) => (issueId === "SEL-1375" ? { agentId: "reviewer", body: BRIEF } : null),
  }), [companyId]);
  const apply = (d: CommandCenterData): CommandCenterData => ({
    ...d,
    attention: d.attention.filter((i) => !gone.has(i.id)),
    runs: d.runs.map((r) => (r.issueId && said[r.issueId] ? { ...r, lines: [...r.lines, ...said[r.issueId]!] } : r)),
  });
  return { actions, apply };
}

const LEVELS: Level[] = ["overview", "tasks", "close", "day"];
/** The level and open task named in this frame's URL, or null for each that it does not name. */
function fromUrl(): { level: Level | null; openId: string | null } {
  const p = new URLSearchParams(window.location.search), z = p.get("z") as Level | null;
  return { level: z && LEVELS.includes(z) ? z : null, openId: p.get("o") };
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-background md:grid md:h-dvh md:grid-cols-[240px_minmax(0,1fr)] md:grid-rows-[60px_minmax(0,1fr)]">
      <div className="hidden border-r border-dashed border-border md:row-span-2 md:block" />
      <div className="h-[60px] border-b border-dashed border-border" />
      <main className="min-h-0 p-4 pb-[var(--sz-calc-14)] md:overflow-auto md:p-6 md:pb-6">{children}</main>
      <div className="fixed inset-x-0 bottom-0 h-[calc(4rem+var(--sz-safe-bottom))] border-t border-dashed border-border bg-background md:hidden" />
    </div>
  );
}

function Demo({ start, openId: open0 = null, handoff: play = false, data = FIXTURE }: { start: Level; openId?: string | null; handoff?: boolean; data?: CommandCenterData }) {
  const [t0] = useState(() => Date.now());
  const [now, setNow] = useState(FIXTURE_NOW);
  useEffect(() => {
    const id = setInterval(() => setNow(FIXTURE_NOW + Date.now() - t0), 1000);
    return () => clearInterval(id);
  }, [t0]);
  const [level, setLevel] = useState<Level>(() => fromUrl().level ?? start);
  const [openId, setOpenId] = useState<string | null>(() => fromUrl().openId ?? open0);
  useEffect(() => {
    const onPop = () => { const u = fromUrl(); setLevel(u.level ?? start); setOpenId(u.openId ?? open0); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [start, open0]);
  const navigate = (l: Level, id: string | null) => {
    setLevel(l);
    setOpenId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("z", l);
    if (id) url.searchParams.set("o", id); else url.searchParams.delete("o");
    window.history.pushState(null, "", url);
  };
  const after = play && now - FIXTURE_NOW >= FIXTURE_HANDOFF_AFTER_MS;
  const shown = useMemo(() => (after ? fixtureAfterHandoff(FIXTURE_NOW + FIXTURE_HANDOFF_AFTER_MS) : null), [after]);
  const { actions, apply } = useFakes(data.attention[0]?.companyId ?? "company");
  const stored = useLeftAt("storybook-fixture");
  const leftAt = new URLSearchParams(window.location.search).has("first") ? stored : FIXTURE_LEFT_AT;
  // Like the page, which needs the selected company: wait for the company list, so markdown knows the issue
  // prefixes and does not look up "FP-90114" as an issue.
  if (!useOptionalCompany()?.companies?.length) return <Frame>{null}</Frame>;
  return (
    <Frame>
      <div className="-m-4 md:-m-6 md:h-[calc(100%+3rem)]">
        <CommandCenterView data={apply(shown?.data ?? data)} now={now} leftAt={leftAt} level={level} openId={openId}
          onNavigate={navigate} handoff={shown?.handoff ?? null} actions={actions} />
      </div>
    </Frame>
  );
}

const meta = {
  title: "Command center/Redesign",
  parameters: {
    layout: "fullscreen",
    docs: { description: { component: "The Command center page with fixture data. Same component as /command-center." } },
  },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Overview: Story = { render: () => <Demo start="overview" handoff /> };
export const Tasks: Story = { render: () => <Demo start="tasks" /> };
export const TasksManyOpen: Story = { name: "Tasks, many open", render: () => <Demo start="tasks" data={FIXTURE_MANY_OPEN} /> };
export const CloseUp: Story = { name: "Close-up", render: () => <Demo start="close" openId="SEL-1302" /> };
export const Day: Story = { name: "The day", render: () => <Demo start="day" /> };
/** The activity read hit its row limit: only rows from 10:30 on came back, so the header and title say "or more" and the cut note shows. */
const FIXTURE_DAY_CUT: CommandCenterData = { ...FIXTURE, activity: ACTIVITY.filter((a) => a.createdAt >= ACTIVITY.find((b) => b.id === "a6")!.createdAt), activityCut: true };
export const DayCut: Story = { name: "The day, list cut", render: () => <Demo start="day" data={FIXTURE_DAY_CUT} /> };
export const DayActivityFailed: Story = { name: "The day, activity not read", render: () => <Demo start="day" data={FIXTURE_ACTIVITY_FAILED} /> };
export const NeedOffMap: Story = { name: "Needs you, task off the map", render: () => <Demo start="overview" data={FIXTURE_OFFMAP} /> };
