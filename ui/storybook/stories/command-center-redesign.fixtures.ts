import { appearanceForPalette, type AgentPaletteId, type AttentionItem } from "@paperclipai/shared";
import type { Handoff } from "../../src/components/command-center/handoff";
import type { CcActivity, CcAgent, CcLine, CcPastRun, CcRun, CcTask, CommandCenterData } from "../../src/components/command-center/model";

/*
 * Fixture data for the Command center stories and model tests. The same day as the picked mock
 * (`cc-data.js`, opened with `play=gate`): 7 top-level tasks with children, 8 lone ones, 16 agents,
 * 5 live runs (one quiet), one decision card, one Gate 1 review at round 3, one failed run, and the mock's
 * runs that finished today (`HISTORY`, for the Close-up's "Earlier today").
 * Ticket ids and titles are the mock's. The attention items copy the shape of real ones read from the
 * lab on 2026-12-01 (a person-reviewer `review` item, a `request_confirmation` interaction).
 * Ids equal identifiers, so the stories read easily.
 */

const DAY = new Date(2026, 11, 1);
/** A local time on the fixture day, as ISO. */
export const at = (h: number, m: number, s = 0) => new Date(DAY.getFullYear(), DAY.getMonth(), DAY.getDate(), h, m, s).toISOString();
/** The fixture's clock: 11:21 local, like the mock. */
export const FIXTURE_NOW = Date.parse(at(11, 21));
/** "Since you left": 09:40, like the mock (`cc-data.js` `LEFT_AT`). */
export const FIXTURE_LEFT_AT = Date.parse(at(9, 40));
const YESTERDAY = new Date(DAY.getFullYear(), DAY.getMonth(), DAY.getDate() - 1, 16, 0).toISOString();

/** An SE Labs agent with its role icon (one of the 16 in AGENT_ICON_NAMES). */
const agent = (id: string, name: string, palette: AgentPaletteId, icon: string): CcAgent => ({ id, name, appearance: appearanceForPalette(palette), icon });
export const AGENTS: CcAgent[] = [
  agent("lead", "Tech Lead", "arctic-blue", "tech-lead"),
  agent("planner", "Planner", "coral-current", "planner"),
  agent("reviewer", "Plan Reviewer", "bubblegum-sky", "plan-reviewer"),
  agent("researcher", "Researcher", "ultraviolet-tide", "researcher"),
  agent("pg", "Price Generation Researcher", "tangerine-cobalt", "price-generation-researcher"),
  agent("mm", "Market Move Researcher", "violet-ember", "market-move-researcher"),
  agent("env", "Environment Researcher", "electric-grove", "environment-researcher"),
  agent("designer", "Designer", "cherry-pop", "designer"),
  agent("tplanner", "Test Planner", "orchid-peach", "test-planner"),
  agent("simplifier", "Simplifier", "flamingo-jade", "simplifier"),
  agent("engineer", "Engineer", "lime-lagoon", "engineer"),
  agent("tester", "Runtime Tester", "pink-lemonade", "runtime-tester"),
  agent("creviewer", "Code Reviewer", "golden-hour", "code-reviewer"),
  agent("rep", "Representative", "turquoise-cherry", "representative"),
  agent("coach", "Reflection Coach", "deep-tide", "reflection-coach"),
  agent("learner", "Learning Agent", "solar-flare", "learning-agent"),
];

const task = (id: string, parentId: string | null, title: string, assignee: string | null, status: string, done?: string | null, blockedByIds: string[] = []): CcTask => ({
  id, identifier: id, title, status, parentId, blockedByIds, assigneeAgentId: assignee,
  updatedAt: done ?? at(11, 0), completedAt: status === "done" ? done ?? YESTERDAY : null,
});

export const TASKS: CcTask[] = [
  task("SEL-1302", null, "FP-90114: Seat boundary: when the user books a seat at the very limit", "lead", "blocked"),
  task("SEL-1325", null, "FP-90227: Live Booking Calendar V2 shows the wrong order", "lead", "in_progress"),
  task("SEL-1351", null, "FP-90341: RS v2: updateRoomSettings (PUT) returns 500", "lead", "in_progress"),
  task("SEL-1356", null, "FP-90452: RoomPlan saveSchedule API intermittent HTTP 500", "lead", "in_progress"),
  task("SEL-1357", null, "FP-90563: RoomPlan Force Rebuild and schedule: I/O error", "lead", "in_progress"),
  task("SEL-687", null, "Runner v2: a skill for kit2", "lead", "in_progress"),
  task("SEL-1223", null, "FP-90678: Single room RoomPlan: Submit and approve", "lead", "done", at(10, 12)),
  // top-level tasks with nothing under them
  ...["SEL-760", "SEL-974", "SEL-1071", "SEL-1117"].map((id) => task(id, null, `${id} waits on people outside the team`, null, "in_review")),
  task("SEL-1150", null, "SEL-1150 waits on people outside the team", null, "in_review", null, ["SEL-1302"]),
  task("SEL-1303", null, "SEL-1303 waits on people outside the team", null, "in_review", null, ["SEL-1302"]),
  task("SEL-1202", null, "SEL-1202 done today", null, "done", at(8, 20)),
  task("SEL-1349", null, "SEL-1349 done today", null, "done", at(9, 10)),

  task("SEL-1339", "SEL-1302", "Research: FP-90114 where the seat limit is checked", "researcher", "done"),
  task("SEL-1345", "SEL-1302", "Runtime check: FP-90114 reproduce at the limit", "tester", "done"),
  task("SEL-1368", "SEL-1302", "Fixes: FP-90114 seat boundary", "planner", "done", at(10, 31)),

  task("SEL-1355", "SEL-1325", "Research: FP-90227 Calendar V2 order", "researcher", "done", at(7, 48)),
  task("SEL-1358", "SEL-1325", "Fixes: FP-90227 Calendar V2 order", "planner", "done", at(8, 35)),
  task("SEL-1360", "SEL-1325", "Plan tests: FP-90227", "tplanner", "done", at(9, 5)),
  task("SEL-1365", "SEL-1325", "Review plan: FP-90227", "simplifier", "done", at(9, 22)),
  task("SEL-1366", "SEL-1325", "Build: FP-90227 Calendar V2 order", "engineer", "done", at(10, 40)),
  task("SEL-1374", "SEL-1325", "Runtime check: FP-90227 Calendar V2 order", "tester", "in_progress"),
  task("SEL-1377", "SEL-1325", "Build: FP-90227 restore the waitlist read", "engineer", "in_progress"),

  task("SEL-1353", "SEL-1351", "Research: FP-90341 Room Settings metadata", "mm", "done", at(9, 18)),
  task("SEL-1352", "SEL-1351", "Research: FP-90341 RCA of PUT updateRoomSettings", "researcher", "done", at(9, 31)),
  task("SEL-1354", "SEL-1351", "Runtime check: FP-90341 reproduce the 500", "tester", "done", at(10, 2)),
  task("SEL-1373", "SEL-1351", "Fixes: FP-90341 PUT updateRoomSettings", "planner", "in_progress"),

  task("SEL-1361", "SEL-1356", "Research: FP-90452 RoomPlan cron hosts", "pg", "done", at(9, 38)),
  task("SEL-1359", "SEL-1356", "Research: FP-90452 intermittent HTTP 500", "researcher", "done", at(9, 44)),
  task("SEL-1372", "SEL-1356", "Runtime check: FP-90452 reproduce the 500", "tester", "done", at(10, 48)),
  task("SEL-1378", "SEL-1356", "Research: FP-90452 local run setup", "env", "in_progress"),
  task("SEL-1376", "SEL-1356", "Fixes: FP-90452 prevent the null cron host", "planner", "in_progress"),

  task("SEL-1363", "SEL-1357", "Research: FP-90563 RoomPlan schedule", "pg", "done", at(8, 50)),
  task("SEL-1362", "SEL-1357", "Research: FP-90563 I/O error on Force Rebuild", "researcher", "done", at(8, 58)),
  task("SEL-1364", "SEL-1357", "Runtime check: FP-90563 reproduce the I/O error", "tester", "done", at(9, 36)),
  // In a person's review the task has no agent assignee (seen on the lab): the waiting agent is the review's returnAgentId.
  task("SEL-1375", "SEL-1357", "Fixes: FP-90563 prevent the I/O error", null, "in_review"),

  task("SEL-1369", "SEL-687", "Review plan: tasks.agent-skill.005", "simplifier", "done", at(9, 55)),
  task("SEL-1367", "SEL-687", "Build tasks.agent-skill.005", "engineer", "done", at(10, 20)),
  task("SEL-1370", "SEL-687", "Criteria check tasks.agent-skill.005", "creviewer", "in_progress"),

  task("SEL-1350", "SEL-1223", "Code review: FP-90678 merge request", "creviewer", "done", at(9, 50)),
];

const lines = (...l: [CcLine["kind"], string][]): CcLine[] => l.map(([kind, text]) => ({ kind, text }));
const live = (id: string, agentId: string, issueId: string, start: string, last: string, l: CcLine[]): CcRun =>
  ({ id, agentId, issueId, startedAt: start, lastEventAt: last, lastOutputAt: last, lines: l });
const fresh = at(11, 20, 55);

export const RUNS: CcRun[] = [
  live("r1", "tester", "SEL-1374", at(11, 2), fresh, lines(
    ["tool", "browser open localhost:4200/booking/calendar"], ["out", "200 · Calendar V2 loaded, 50 rows"],
    ["thought", "Rows must sort by booking time, newest first."])),
  // quiet: nothing since 11:14, 7 min before the fixture's clock
  live("r2", "engineer", "SEL-1377", at(10, 58), at(11, 14), lines(
    ["thought", "The waitlist read needs the V2 mapper too."], ["tool", "Edit booking-service/WaitlistReader.java  +18 −4"],
    ["tool", "Bash ./gradlew :booking-service:test"])),
  live("r3", "planner", "SEL-1373", at(11, 9), fresh, lines(
    ["thought", "Send-back 1: open item 2 has no source. Find the caller."], ["tool", "codegraph_explore updateRoomSettings RoomSettingsController"],
    ["out", "3 callers in 2 files"])),
  live("r4", "planner", "SEL-1376", at(11, 14), fresh, lines(
    ["thought", "Root cause first: where does the cron host go null?"], ["tool", "Grep \"cronHost\" roomplan-api"],
    ["out", "9 matches in 4 files"])),
  live("r6", "creviewer", "SEL-1370", at(10, 50), fresh, lines(
    ["tool", "Read docs/tasks/agent-skill.005.md"], ["thought", "Criterion 4: the skill loads with no MCP server."],
    ["tool", "Bash npx vitest run skills/kit2"])),
];

/** The mock's finished runs of the day (`cc-data.js` `HISTORY`): agent, task, start, end, and how it ended. */
const ran = (agentId: string, issueId: string, s: [number, number], e: [number, number], status = "succeeded"): CcPastRun =>
  ({ id: `p-${issueId}-${s.join("")}`, agentId, issueId, status, startedAt: at(...s), finishedAt: at(...e) });
export const PAST: CcPastRun[] = [
  ran("lead", "SEL-1325", [7, 20], [7, 31]), ran("researcher", "SEL-1355", [7, 31], [7, 48]), ran("lead", "SEL-1325", [7, 48], [7, 55]),
  ran("planner", "SEL-1358", [7, 55], [8, 18]), ran("reviewer", "SEL-1358", [8, 18], [8, 35]), ran("lead", "SEL-1325", [8, 35], [8, 39]),
  ran("lead", "SEL-1325", [8, 45], [8, 52]), ran("tplanner", "SEL-1360", [8, 52], [9, 5]), ran("simplifier", "SEL-1365", [9, 6], [9, 22]),
  ran("engineer", "SEL-1366", [9, 24], [10, 40]),
  ran("lead", "SEL-1357", [8, 20], [8, 30]), ran("pg", "SEL-1363", [8, 30], [8, 50]), ran("researcher", "SEL-1362", [8, 31], [8, 58]),
  ran("tester", "SEL-1364", [9, 0], [9, 36]), ran("planner", "SEL-1375", [9, 38], [10, 4]), ran("reviewer", "SEL-1375", [10, 4], [10, 20]),
  ran("planner", "SEL-1375", [10, 20], [10, 36]), ran("reviewer", "SEL-1375", [10, 36], [10, 47]), ran("planner", "SEL-1375", [10, 47], [11, 12]),
  ran("lead", "SEL-1351", [8, 58], [9, 4]), ran("mm", "SEL-1353", [9, 4], [9, 18]), ran("researcher", "SEL-1352", [9, 5], [9, 31]),
  ran("tester", "SEL-1354", [9, 38], [10, 2]), ran("planner", "SEL-1373", [10, 5], [10, 34]), ran("reviewer", "SEL-1373", [10, 47], [10, 55]),
  ran("lead", "SEL-1356", [9, 14], [9, 20]), ran("pg", "SEL-1361", [9, 20], [9, 38]), ran("researcher", "SEL-1359", [9, 32], [9, 44]),
  ran("tester", "SEL-1372", [10, 4], [10, 48]), ran("env", "SEL-1378", [10, 44], [10, 52], "failed"),
  ran("simplifier", "SEL-1369", [9, 40], [9, 55]), ran("engineer", "SEL-1367", [8, 10], [9, 20]), ran("lead", "SEL-687", [9, 22], [9, 30]),
  ran("creviewer", "SEL-1350", [9, 28], [9, 50]), ran("lead", "SEL-1223", [9, 50], [10, 12]),
  ran("planner", "SEL-1368", [9, 2], [9, 34]), ran("reviewer", "SEL-1368", [10, 22], [10, 31]), ran("lead", "SEL-1302", [10, 31], [10, 39]),
];

const COMPANY = "fixture-company";
const issueSubject = (id: string, extra: Record<string, unknown> = {}) => {
  const t = TASKS.find((x) => x.id === id)!;
  return {
    kind: "issue" as const, id, companyId: COMPANY, title: t.title, identifier: id, status: t.status, href: `/SEL/issues/${id}`,
    metadata: { priority: "medium", assigneeAgentId: t.assigneeAgentId, assigneeUserId: null, reviewPolicy: null, ...extra },
  };
};
/** An attention item with the fields the page does not read filled with defaults. */
const item = (fields: Pick<AttentionItem, "sourceKind" | "subject" | "whyNow" | "createdAt"> & Partial<AttentionItem>): AttentionItem => ({
  id: `${fields.sourceKind}:${fields.subject.id}`, companyId: COMPANY, decisionVerbs: [], inlineResolvable: false, entryRule: "", exitRule: "",
  dedupKey: fields.subject.id, dismissalKey: `attention:${fields.subject.id}`, dismissal: null, severity: "medium", rank: 1,
  activityAt: fields.createdAt, updatedAt: fields.createdAt, relatedIssue: null, project: null, workspace: null, expiresAt: null,
  ruleKey: null, originAgentName: null, queues: [], shelf: false, retentionDays: 30, keep: false, archivedAt: null, retentionVersion: 1,
  decideBy: null, decideByAttribution: null, snoozedUntil: null, detail: null, trainingExampleId: null, ...fields,
});

export const ATTENTION: AttentionItem[] = [
  item({
    sourceKind: "issue_thread_interaction",
    subject: { kind: "interaction", id: "ix-1302", companyId: COMPANY, title: "Question", identifier: null, status: "pending", href: "/SEL/issues/SEL-1302#interaction-ix-1302",
      metadata: { kind: "ask_user_questions", issueId: "SEL-1302", createdByAgentId: "lead", isPlanTarget: false, targetDocumentKey: null } },
    relatedIssue: issueSubject("SEL-1302"),
    whyNow: "Agent asked the board a question.",
    detail: { kind: "questions", questionCount: 1, firstQuestionText: "FP-90114: two fixes passed Gate 1. Which one do we build?", images: [] } as AttentionItem["detail"],
    createdAt: at(10, 39),
  }),
  item({
    sourceKind: "issue_thread_interaction",
    subject: { kind: "interaction", id: "ix-1373", companyId: COMPANY, title: "Confirmation requested", identifier: null, status: "pending", href: "/SEL/issues/SEL-1373#interaction-ix-1373",
      metadata: { kind: "request_confirmation", issueId: "SEL-1373", createdByAgentId: "planner", isPlanTarget: false, targetDocumentKey: null } },
    relatedIssue: issueSubject("SEL-1373"),
    whyNow: "Agent asked the board to confirm.",
    detail: { kind: "confirmation", promptExcerpt: "FP-90341: the PUT fix passed Gate 1. Send it to Build now?", isPlanTarget: false, images: [] } as AttentionItem["detail"],
    createdAt: at(11, 4),
  }),
  item({
    sourceKind: "review",
    subject: issueSubject("SEL-1375", { assigneeAgentId: null, assigneeUserId: "board", reviewCase: "person_reviewer", changesRequestedCount: 3, maxReviewRounds: 3, returnAgentId: "planner" }),
    whyNow: "Issue is in review and the current execution participant is a user.",
    detail: { kind: "generic", summaryExcerpt: "Fixes: FP-90563 prevent the I/O error", images: [] } as AttentionItem["detail"],
    createdAt: at(9, 38), updatedAt: at(11, 12), activityAt: at(11, 12),
  }),
  item({
    sourceKind: "failed_run",
    subject: { kind: "run", id: "run-1378", companyId: COMPANY, title: "Run failed", identifier: null, status: "failed", href: "/SEL/agents/env/runs/run-1378",
      metadata: { agentId: "env", issueId: "SEL-1378" } },
    relatedIssue: issueSubject("SEL-1378"),
    whyNow: "Bounded retry exhausted.",
    detail: { kind: "failed_run", agentName: "Environment Researcher", failureReasonExcerpt: "the VPN sign-in expired" } as AttentionItem["detail"],
    createdAt: at(10, 52),
  }),
];

/**
 * Today's activity rows the day view reads, in the shape the lab's rows have (2026-12-01): two Gate 1 send-backs
 * on SEL-1375 (an `issue.updated` whose review decided "changes requested"), a confirmation asked at 08:40 and
 * accepted at 09:05, a question answered at 07:50 that was asked yesterday (no asked row), the open question on
 * SEL-1302, and one `issue.updated` that is not a send-back.
 */
const review = (outcome: string | null, decisionId: string | null) => ({ status: outcome ?? "pending", currentStageType: "review", lastDecisionId: decisionId, lastDecisionOutcome: outcome });
const updated = (id: string, issueId: string, t: string, by: string, change: Record<string, unknown>): CcActivity =>
  ({ id, action: "issue.updated", actorType: by === "board" ? "user" : "agent", actorId: by === "board" ? "local-board" : by, entityId: issueId, createdAt: t, details: { changes: change } });
const card = (id: string, verb: string, issueId: string, t: string, by: string, interactionId: string, kind: string): CcActivity =>
  ({ id, action: `issue.thread_interaction_${verb}`, actorType: by === "board" ? "user" : "agent", actorId: by === "board" ? "local-board" : by, entityId: issueId, createdAt: t,
    details: { interactionId, interactionKind: kind, interactionStatus: verb === "created" ? "pending" : verb } });
export const ACTIVITY: CcActivity[] = [
  card("a1", "answered", "SEL-1351", at(7, 50), "board", "i-old", "ask_user_questions"),
  card("a2", "created", "SEL-1325", at(8, 40), "lead", "i-conf", "request_confirmation"),
  card("a3", "accepted", "SEL-1325", at(9, 5), "board", "i-conf", "request_confirmation"),
  // SEL-1288 is not on the map (not in TASKS), so its day row is plain text, not a button.
  updated("a8", "SEL-1288", at(9, 20), "reviewer", { executionState: { from: review(null, null), to: review("changes_requested", "d3") } }),
  updated("a4", "SEL-1375", at(10, 20), "reviewer", { executionState: { from: review(null, null), to: review("changes_requested", "d1") } }),
  updated("a5", "SEL-1325", at(10, 30), "lead", { status: { from: "todo", to: "in_progress" } }),
  card("a6", "created", "SEL-1302", at(10, 39), "lead", "i-open", "ask_user_questions"),
  updated("a7", "SEL-1375", at(10, 47), "reviewer", { executionState: { from: review("changes_requested", "d1"), to: review("changes_requested", "d2") } }),
].reverse();

/**
 * A confirmation on SEL-1290, a task the page's task list does not have (as past the list's 500-task limit):
 * its dock row opens a Close-up with the card and its answer block, and a link to the task page.
 */
export const OFFMAP_NEED: AttentionItem = item({
  sourceKind: "issue_thread_interaction",
  subject: { kind: "interaction", id: "ix-1290", companyId: COMPANY, title: "Confirmation requested", identifier: null, status: "pending", href: "/SEL/issues/SEL-1290#interaction-ix-1290",
    metadata: { kind: "request_confirmation", issueId: "SEL-1290", createdByAgentId: "lead", isPlanTarget: false, targetDocumentKey: null } },
  relatedIssue: { kind: "issue", id: "SEL-1290", companyId: COMPANY, title: "Close the old cron host ticket", identifier: "SEL-1290", status: "done", href: "/SEL/issues/SEL-1290", metadata: {} },
  whyNow: "Agent asked the board to confirm.",
  detail: { kind: "confirmation", promptExcerpt: "Close the old cron host ticket now?", isPlanTarget: false, images: [] } as AttentionItem["detail"],
  createdAt: at(8, 15),
});

export const FIXTURE: CommandCenterData = { tasks: TASKS, agents: AGENTS, runs: RUNS, attention: ATTENTION, past: PAST, activity: ACTIVITY, activityCut: false };

/** The hand-off the mock plays: the Code Reviewer finishes SEL-1370, the Tech Lead picks up SEL-687. */
export const FIXTURE_HANDOFF_AFTER_MS = 6_000;
export function fixtureAfterHandoff(atMs: number): { data: CommandCenterData; handoff: Handoff } {
  const iso = new Date(atMs).toISOString();
  return {
    data: {
      ...FIXTURE,
      tasks: TASKS.map((t) => (t.id === "SEL-1370" ? { ...t, status: "done", completedAt: iso } : t)),
      runs: [...RUNS.filter((r) => r.id !== "r6"), live("r7", "lead", "SEL-687", iso, iso, lines(
        ["tool", "GET /api/issues/SEL-1370/comments"], ["out", "verdict: Clean, 6 of 6 criteria"]))],
    },
    handoff: { at: atMs, fromAgentId: "creviewer", fromIssueId: "SEL-1370", toAgentId: "lead", toIssueId: "SEL-687" },
  };
}

/**
 * SEL-1356 with 4 more open children, so its Tasks card shows "+2 more open" (the mock's day has no card over 4
 * rows). Also long words with no space: SEL-1356's title and the Planner's name (its run rows and the Gate 1
 * need row), to show they end in an ellipsis.
 */
const LONG_WORD = "RoomPlannerRebuildSchedulerCronHostsConfigurationReloadWatch";
export const FIXTURE_MANY_OPEN: CommandCenterData = {
  ...FIXTURE,
  agents: AGENTS.map((a) => (a.id === "planner" ? { ...a, name: "PlannerAgentWithAVeryLongNameAndNoSpaces" } : a)),
  tasks: [
    ...TASKS.map((t) => (t.id === "SEL-1356" ? { ...t, title: `FP-90452: ${LONG_WORD} returns HTTP 500` } : t)),
    ...[1380, 1381, 1382, 1383].map((n) => task(`SEL-${n}`, "SEL-1356", `Follow-up ${n - 1379}: FP-90452 check another cron host`, "pg", "todo")),
  ],
};

/**
 * FIXTURE plus a need whose task is not in the task list, and with its failed run on no task (story "Needs you,
 * task off the map"): the header's "1 failed" and the dock row both open that run's Close-up.
 */
export const FIXTURE_OFFMAP: CommandCenterData = {
  ...FIXTURE,
  attention: [...ATTENTION.map((i) => (i.sourceKind === "failed_run" ? { ...i, relatedIssue: null, subject: { ...i.subject, metadata: { agentId: "env" } } } : i)), OFFMAP_NEED],
};
/** FIXTURE with today's activity read failed (story "The day, activity not read"). */
export const FIXTURE_ACTIVITY_FAILED: CommandCenterData = { ...FIXTURE, activity: undefined, activityFailed: true };
