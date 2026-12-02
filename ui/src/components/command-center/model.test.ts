import { describe, expect, it } from "vitest";
import type { AttentionItem } from "@paperclipai/shared";
import { ACTIVITY, ATTENTION, FIXTURE, FIXTURE_MANY_OPEN, FIXTURE_NOW, FIXTURE_OFFMAP, OFFMAP_NEED, PAST, RUNS, TASKS, at } from "../../../storybook/stories/command-center-redesign.fixtures";
import {
  dayRows,
  isSendBack,
  sinceCounts,
  sinceOf,
  startOfDay,
  cardRows, clusters, doneOf, pickTasks, earlierToday, isOpenRow, needKey, pinnedTaskIds, stuckKey, taskOfItem, gateOf, headerCounts, minsText, needsOf, overviewLayout, quiet, reviewKind, reviewMax, reviewRound, roundText, spanText, stuckOf, topTask,
  taskState, PAST_ROWS, type CcPastRun, type CommandCenterData, type OverviewInput,
} from "./model";

const review = ATTENTION.find((i) => i.sourceKind === "review")!;
const withCase = (reviewCase: string): AttentionItem => ({ ...review, subject: { ...review.subject, metadata: { ...review.subject.metadata, reviewCase } } });
const inputsOf = (data: CommandCenterData): { input: OverviewInput[]; lone: string[] } => {
  const { tickets, lone } = clusters(data.tasks);
  return {
    input: tickets.map((c) => ({ id: c.root.id, needHere: false, kids: c.kids.map((k) => ({ id: k.id, size: k.status === "done" ? "done" as const : "big" as const })) })),
    lone: lone.map((t) => t.id),
  };
};

describe("clusters", () => {
  it("groups children under their top-level task and keeps the rest lone", () => {
    const { tickets, lone } = clusters(FIXTURE.tasks);
    expect(tickets.map((c) => c.root.id)).toEqual(["SEL-687", "SEL-1302", "SEL-1325", "SEL-1351", "SEL-1356", "SEL-1357", "SEL-1223"]);
    expect(tickets.find((c) => c.root.id === "SEL-1325")!.kids).toHaveLength(7);
    expect(lone).toHaveLength(8);
  });

  it("counts grandchildren as kids of the top-level task", () => {
    const tasks = [...FIXTURE.tasks, { ...FIXTURE.tasks.find((t) => t.id === "SEL-1374")!, id: "SEL-9", identifier: "SEL-9", parentId: "SEL-1374" }];
    expect(clusters(tasks).tickets.find((c) => c.root.id === "SEL-1325")!.kids.map((k) => k.id)).toContain("SEL-9");
  });
});

describe("overviewLayout", () => {
  const { input, lone } = inputsOf(FIXTURE);
  const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
    a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

  it.each([[1440, 838, 4], [390, 700, 2]])("lays %ipx out in %i columns with no cells on top of each other and every dot inside its cell", (w, h, cols) => {
    const out = overviewLayout(input, lone, w, h);
    expect(out.phone).toBe(w <= 860);
    expect(new Set(out.clusters.map((c) => Math.round(c.x))).size).toBe(cols);
    for (const c of out.clusters) expect(c.pr).toBeGreaterThan(0);
    for (const [i, a] of out.clusters.entries()) for (const b of out.clusters.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
    for (const c of out.clusters) for (const k of c.kids) {
      expect(k.d).toBeGreaterThan(0);
      expect(k.x - k.d / 2).toBeGreaterThanOrEqual(c.x);
      expect(k.x + k.d / 2).toBeLessThanOrEqual(c.x + c.w);
    }
    expect(out.lone).toHaveLength(lone.length);
  });

  // The map is the window less the app sidebar (240) and the dock (300): windows of 861, 1024, 1140, 1280, 1440, and 1920 px.
  it.each([321, 484, 600, 740, 900, 1380])("keeps every ring, dot, and lone task inside a %ipx map, none on top of another", (w) => {
    const out = overviewLayout(input, lone, w, 656, false);
    const cols = new Set(out.clusters.map((c) => Math.round(c.x))).size;
    expect(cols).toBe(Math.min(4, Math.floor(w / 210)));
    for (const c of out.clusters) {
      expect(c.cx - c.pr - 10).toBeGreaterThanOrEqual(c.x);
      expect(c.cx + c.pr + 10).toBeLessThanOrEqual(c.x + c.w);
      for (const k of c.kids) {
        expect(k.x - k.d / 2).toBeGreaterThanOrEqual(c.x);
        expect(k.x + k.d / 2).toBeLessThanOrEqual(Math.min(c.x + c.w, w));
      }
    }
    for (const l of out.lone) {
      expect(l.x - 22).toBeGreaterThanOrEqual(0);
      expect(l.x + 22).toBeLessThanOrEqual(w);
    }
    for (const [i, a] of out.lone.entries()) for (const b of out.lone.slice(i + 1)) {
      if (Math.abs(a.y - b.y) < 1) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(44);
    }
    expect(out.lone).toHaveLength(lone.length);
  });

  it.each([[1440, 838], [390, 700]])("keeps a ring of 35 done children inside its cell at %ipx, dots apart", (w, h) => {
    const many: OverviewInput[] = [0, 1].map((r) => ({ id: `R-${r}`, needHere: false, kids: Array.from({ length: 35 }, (_, i) => ({ id: `R-${r}-${i}`, size: "done" as const })) }));
    const out = overviewLayout(many, [], w, h);
    for (const c of out.clusters) {
      for (const k of c.kids) {
        expect(k.d).toBeGreaterThanOrEqual(4);
        expect(k.x - k.d / 2).toBeGreaterThanOrEqual(c.x);
        expect(k.x + k.d / 2).toBeLessThanOrEqual(c.x + c.w);
      }
      for (const [i, a] of c.kids.entries()) for (const b of c.kids.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual((a.d + b.d) / 2);
    }
  });
});

describe("headerCounts", () => {
  it("counts live runs, idle agents, needs, failed runs, and tasks done today", () => {
    const counts = headerCounts(FIXTURE, FIXTURE_NOW);
    expect(counts.live).toBe(5);
    expect(counts.idle).toHaveLength(12);
    expect(counts.needs).toBe(3);
    expect(counts.failed).toBe(1);
    // SEL-1339 and SEL-1345 were done yesterday
    expect(counts.doneToday).toBe(21);
  });
});

describe("needsOf", () => {
  it("keeps review rows, oldest first, with the agents they hold", () => {
    const rows = needsOf(FIXTURE);
    expect(rows.map((r) => [r.issueId, r.kicker])).toEqual([["SEL-1302", "Question"], ["SEL-1373", "Decision"], ["SEL-1375", "Gate 1 · round 3 of 3"]]);
    expect(rows[0].holds).toEqual(["lead"]);
    expect(rows[0].blockedIds).toHaveLength(2);
    expect(rows[2].holds).toEqual(["planner"]);
  });

  it("keeps a need whose task is off the map, and opens it by its task id with a stand-in task", () => {
    expect(TASKS.some((t) => t.id === "SEL-1290")).toBe(false);
    const row = needsOf(FIXTURE_OFFMAP).find((r) => r.item.id === OFFMAP_NEED.id)!;
    expect([needKey(row), taskOfItem(row.item)?.identifier]).toEqual(["SEL-1290", "SEL-1290"]);
    // The page keeps every task a need, failed run, or live run is on, so it is on the map when the list has it.
    expect([...pinnedTaskIds(ATTENTION, RUNS)]).toEqual(expect.arrayContaining(["SEL-1302", "SEL-1373", "SEL-1375", "SEL-1378"]));
    expect(stuckOf(FIXTURE, FIXTURE_NOW).map(stuckKey)).toEqual(expect.arrayContaining(["SEL-1378"]));
  });

  it("drops blocker_attention and a review that waits on an approval", () => {
    const blocker = { ...review, id: "b", sourceKind: "blocker_attention" } as AttentionItem;
    const rows = needsOf({ ...FIXTURE, attention: [...ATTENTION, blocker, withCase("approval")] });
    expect(rows).toHaveLength(3);
  });
});

describe("reviewKind", () => {
  it("labels each review case", () => {
    expect(reviewKind(withCase("person_reviewer"))).toBe("Gate 1");
    expect(reviewKind(withCase("person_assignee"))).toBe("Review");
    expect(reviewKind(withCase("stalled"))).toBe("Stalled review");
    expect(reviewKind(withCase("approval"))).toBeNull();
    expect(reviewRound(review)).toBe(3);
  });

  it("shows the round limit only when the server sent it", () => {
    const withMax = (maxReviewRounds: unknown): AttentionItem => ({ ...review, subject: { ...review.subject, metadata: { ...review.subject.metadata, maxReviewRounds } } });
    expect(roundText(review)).toBe("round 3 of 3");
    expect(roundText(withMax(5))).toBe("round 3 of 5");
    expect(roundText(withMax(undefined))).toBe("round 3");
    expect(reviewMax(withMax(0))).toBeNull();
  });
});

describe("quiet and stuckOf", () => {
  const r2 = RUNS.find((r) => r.id === "r2")!;

  it("calls a run quiet past 2 minutes with no sign of life", () => {
    expect(quiet(r2, FIXTURE_NOW)).toBe(true);
    expect(quiet(r2, Date.parse(at(11, 15)))).toBe(false);
  });

  it("counts a new event as a sign of life though output is old", () => {
    expect(quiet({ ...r2, lastEventAt: at(11, 20, 30) }, FIXTURE_NOW)).toBe(false);
  });

  it("lists failed runs, then quiet runs", () => {
    expect(stuckOf(FIXTURE, FIXTURE_NOW).map((s) => [s.kind, s.issueId])).toEqual([["fail", "SEL-1378"], ["quiet", "SEL-1377"]]);
  });
});

describe("cardRows", () => {
  const card = (data: CommandCenterData, id: string) => cardRows(clusters(data.tasks).tickets.find((c) => c.root.id === id)!, taskState(data, FIXTURE_NOW).kindOf);

  it("puts what needs you first, then a failed run, a quiet run, live work, then open tasks", () => {
    expect(card(FIXTURE, "SEL-1356")).toEqual({ rows: ["SEL-1378", "SEL-1376"], more: 0, done: 3, all: 5 });
    expect(card(FIXTURE, "SEL-1325").rows).toEqual(["SEL-1377", "SEL-1374"]);
    const s = taskState(FIXTURE_MANY_OPEN, FIXTURE_NOW);
    expect(card(FIXTURE_MANY_OPEN, "SEL-1356").rows.map(s.kindOf)).toEqual(["fail", "live", "open", "open"]);
  });

  it("gives the top-level task a row only when something is on it", () => {
    expect(card(FIXTURE, "SEL-1302").rows).toEqual(["SEL-1302"]);
    expect(card(FIXTURE, "SEL-687").rows).toEqual(["SEL-1370"]);
  });

  it("shows 4 rows at most and counts the rest as more open, and done children for the fold", () => {
    expect(card(FIXTURE_MANY_OPEN, "SEL-1356")).toEqual({ rows: ["SEL-1378", "SEL-1376", "SEL-1380", "SEL-1381"], more: 2, done: 3, all: 9 });
    expect(card(FIXTURE, "SEL-1223")).toEqual({ rows: [], more: 0, done: 1, all: 1 });
  });

  it("leaves out cancelled children with nothing on them", () => {
    const data = { ...FIXTURE_MANY_OPEN, tasks: FIXTURE_MANY_OPEN.tasks.map((t) => (t.id === "SEL-1380" ? { ...t, status: "cancelled" } : t)) };
    expect(card(data, "SEL-1356")).toMatchObject({ rows: ["SEL-1378", "SEL-1376", "SEL-1381", "SEL-1382"], more: 1 });
    // The Close-up's open children use the same rule.
    expect(isOpenRow(data.tasks.find((t) => t.id === "SEL-1380")!, taskState(data, FIXTURE_NOW).kindOf)).toBe(false);
  });
});

describe("spanText and minsText", () => {
  it("count a day or more in days and hours", () => {
    expect(spanText(83_000)).toBe("1:23");
    expect(spanText(3_723_000)).toBe("1:02:03");
    expect(spanText(59 * 86_400_000 + 5 * 3_600_000 + 1)).toBe("59 d 05 h");
    expect(minsText(65 * 60_000)).toBe("1 h 05");
    expect(minsText(26 * 3_600_000)).toBe("1 d 02 h");
  });
});

describe("topTask", () => {
  it("goes to the oldest need, then a failed run, then a quiet run", () => {
    expect(topTask(FIXTURE, FIXTURE_NOW)).toBe("SEL-1302");
    const noNeeds = { ...FIXTURE, attention: ATTENTION.filter((i) => i.sourceKind === "failed_run") };
    expect(topTask(noNeeds, FIXTURE_NOW)).toBe("SEL-1378");
    expect(topTask({ ...noNeeds, attention: [] }, FIXTURE_NOW)).toBe("SEL-1377");
  });
});

describe("earlierToday", () => {
  const ids = (r: ReturnType<typeof earlierToday>) => r.rows.map((x) => (x.kind === "run" ? `${x.run.agentId} ${x.run.finishedAt!.slice(11, 16)}` : `${x.task.id} done`));
  const end = (h: number, m: number) => at(h, m).slice(11, 16);

  it("keeps the task's runs that finished today and its children done today, oldest first", () => {
    // SEL-1302: one run 10:31 to 10:39 and SEL-1368 done 10:31; SEL-1339 and SEL-1345 were done yesterday.
    expect(ids(earlierToday(PAST, TASKS, "SEL-1302", FIXTURE_NOW))).toEqual([`lead ${end(10, 39)}`, "SEL-1368 done"]);
    expect(earlierToday(PAST, TASKS, "SEL-974", FIXTURE_NOW)).toEqual({ rows: [], more: 0 });
  });

  it("folds to the newest 4 on a big screen and 3 on a phone, and counts the rest", () => {
    // SEL-1375 has 5 runs today.
    const desk = earlierToday(PAST, TASKS, "SEL-1375", FIXTURE_NOW, PAST_ROWS.desk);
    expect(desk.more).toBe(1);
    expect(ids(desk)).toEqual([`reviewer ${end(10, 20)}`, `planner ${end(10, 36)}`, `reviewer ${end(10, 47)}`, `planner ${end(11, 12)}`]);
    const phone = earlierToday(PAST, TASKS, "SEL-1375", FIXTURE_NOW, PAST_ROWS.phone);
    expect([phone.rows.length, phone.more]).toEqual([3, 2]);
    expect(earlierToday(PAST, TASKS, "SEL-1375", FIXTURE_NOW, Infinity).more).toBe(0);
  });

  it("leaves out runs still going, runs of other days, and runs that end after now", () => {
    const run = (id: string, finishedAt: string | null): CcPastRun => ({ id, agentId: "lead", issueId: "SEL-974", status: "succeeded", startedAt: at(9, 0), finishedAt });
    const yesterday = new Date(FIXTURE_NOW - 86_400_000).toISOString();
    const runs = [run("a", null), run("b", yesterday), run("c", at(11, 30)), run("d", at(9, 5))];
    expect(earlierToday(runs, TASKS, "SEL-974", FIXTURE_NOW).rows.map((r) => r.kind === "run" && r.run.id)).toEqual(["d"]);
  });
});

describe("gateOf", () => {
  it("finds the Gate 1 review on the task or on its open Fixes child", () => {
    const needs = needsOf(FIXTURE);
    expect(gateOf(FIXTURE, needs, "SEL-1375")?.issueId).toBe("SEL-1375");
    expect(gateOf(FIXTURE, needs, "SEL-1357")?.issueId).toBe("SEL-1375");
    expect(gateOf(FIXTURE, needs, "SEL-1302")).toBeNull();
  });
});

describe("dayRows and sinceCounts", () => {
  const t = (h: number, m: number) => Date.parse(at(h, m));
  const label = (r: ReturnType<typeof dayRows>[number]) =>
    `${new Date(r.at).toTimeString().slice(0, 5)} ${r.kind}${r.verb ? `:${r.verb}` : ""} ${r.issueId}${r.waitedMs !== undefined ? ` waited ${r.waitedMs === null ? "?" : r.waitedMs / 60_000}` : ""}`;

  it("lists the day newest first: done today, send-backs, failed runs, answers with their wait, and asks", () => {
    const rows = dayRows(FIXTURE, FIXTURE_NOW);
    expect(rows.filter((r) => r.kind !== "done").map(label)).toEqual([
      "10:52 failed SEL-1378",
      "10:47 sentback SEL-1375",
      "10:39 asked SEL-1302",
      "10:20 sentback SEL-1375",
      "09:20 sentback SEL-1288",
      "09:05 answered:accepted SEL-1325 waited 25",
      "08:40 asked SEL-1325",
      "07:50 answered:answered SEL-1351 waited ?",
    ]);
    // 21 tasks were done today in the fixture (SEL-1339 and SEL-1345, done yesterday, are not rows); newest first.
    const done = rows.filter((r) => r.kind === "done").map(label);
    expect([done.length, done[0], done.at(-1)]).toEqual([21, "10:48 done SEL-1372", "07:48 done SEL-1355"]);
    expect(rows.map((r) => r.at)).toEqual([...rows.map((r) => r.at)].sort((a, b) => b - a));
  });

  it("names who did it and what the card was", () => {
    const rows = dayRows(FIXTURE, FIXTURE_NOW);
    expect(rows.find((r) => r.id === "a3")).toMatchObject({ by: "you", verb: "accepted", what: "a confirmation", waitedMs: 25 * 60_000 });
    expect(rows.find((r) => r.id === "a6")).toMatchObject({ by: "agent", agentId: "lead", what: "a question" });
    expect(rows.find((r) => r.id === "a4")).toMatchObject({ by: "agent", agentId: "reviewer" });
  });

  it("counts a send-back only when the review just decided changes requested", () => {
    expect(ACTIVITY.filter(isSendBack).map((a) => a.id)).toEqual(["a7", "a4", "a8"]);
    // The real row from the lab (PAP-49, 2026-12-01 22:36): a person sent it back at the review stage.
    const lab = { id: "x", action: "issue.updated", actorType: "user", actorId: "local-board", entityId: "PAP-49", createdAt: at(16, 36), details: { changes: {
      status: { from: "in_review", to: "in_progress" },
      executionState: { from: { status: "pending", lastDecisionId: null, lastDecisionOutcome: null }, to: { status: "changes_requested", lastDecisionId: "f5bef724", lastDecisionOutcome: "changes_requested" } },
    } } };
    expect(isSendBack(lab)).toBe(true);
    // The same decision seen again (an unrelated change logged while the state still says changes requested) is not a new send-back.
    const again = { ...lab, details: { changes: { executionState: { from: lab.details.changes.executionState.to, to: { ...lab.details.changes.executionState.to, currentStageIndex: 1 } } } } };
    expect(isSendBack(again)).toBe(false);
  });

  it("claims no wait and no \"before today\" for an answer whose ask is missing from a cut list", () => {
    expect(dayRows(FIXTURE, FIXTURE_NOW).find((r) => r.id === "a1")?.waitedMs).toBeNull();
    expect(dayRows({ ...FIXTURE, activityCut: true }, FIXTURE_NOW).find((r) => r.id === "a1")?.waitedMs).toBeUndefined();
  });

  it("counts from the time you left, or from midnight when there is none", () => {
    const rows = dayRows(FIXTURE, FIXTURE_NOW);
    expect(sinceCounts(rows, t(10, 25), FIXTURE_NOW, FIXTURE)).toEqual({ from: t(10, 25), left: true, done: 3, sentBack: 1, cut: false });
    expect(sinceCounts(rows, null, FIXTURE_NOW, FIXTURE)).toEqual({ from: startOfDay(FIXTURE_NOW), left: false, done: 21, sentBack: 3, cut: false });
  });

  it("keeps a stored time only when it is today and not in the future", () => {
    expect(sinceOf(t(10, 25), FIXTURE_NOW)).toBe(t(10, 25));
    expect(sinceOf(null, FIXTURE_NOW)).toBeNull();
    expect(sinceOf(startOfDay(FIXTURE_NOW) - 1, FIXTURE_NOW)).toBeNull();
    expect(sinceOf(FIXTURE_NOW + 60_000, FIXTURE_NOW)).toBeNull();
  });

  it("says the counts may be short when the read was cut after the since time", () => {
    const cut = { ...FIXTURE, activity: ACTIVITY.filter((a) => Date.parse(a.createdAt) >= t(10, 0)), activityCut: true };
    expect(sinceCounts(dayRows(cut, FIXTURE_NOW), t(9, 0), FIXTURE_NOW, cut).cut).toBe(true);
    expect(sinceCounts(dayRows(cut, FIXTURE_NOW), t(10, 25), FIXTURE_NOW, cut).cut).toBe(false);
  });

  it("is empty on an empty day", () => {
    const empty = { ...FIXTURE, tasks: TASKS.filter((x) => x.status !== "done"), past: [], activity: [] };
    expect(dayRows(empty, FIXTURE_NOW)).toEqual([]);
    expect(sinceCounts([], null, FIXTURE_NOW, empty)).toMatchObject({ done: 0, sentBack: 0, cut: false });
  });
});

describe("pickTasks", () => {
  // Midday, so the test reads the same in any time zone.
  const now = Date.parse("2026-03-10T12:00:00Z");
  const yesterday = "2026-03-09T12:00:00Z", lastWeek = "2026-03-03T12:00:00Z";
  const row = (id: string, status: string, parentId: string | null, completedAt: string | null = null) => ({ id, status, parentId, completedAt });
  const asTasks = (rows: ReturnType<typeof row>[]) => rows.map((r) => ({ ...r, identifier: r.id, title: r.id, blockedByIds: [], assigneeAgentId: null, updatedAt: null }));

  it("keeps every done child of an open top-level task, whatever day it was done", () => {
    const rows = [
      row("T-1", "in_review", null),
      row("T-2", "done", "T-1", yesterday),
      row("T-3", "done", "T-1", lastWeek),
      row("T-4", "done", "T-3", lastWeek),
      row("T-5", "cancelled", "T-1"),
    ];
    const kept = pickTasks(rows, now, new Set());
    expect(kept.map((r) => r.id).sort()).toEqual(["T-1", "T-2", "T-3", "T-4"]);
    const { tickets, lone } = clusters(asTasks(kept));
    expect(lone).toEqual([]);
    expect(tickets).toHaveLength(1);
    expect(doneOf(tickets[0]!)).toEqual({ done: 3, all: 3 });
  });

  it("leaves out a tree with nothing open, nothing done today, and nothing pinned", () => {
    const rows = [row("T-1", "done", null, lastWeek), row("T-2", "done", "T-1", lastWeek), row("T-3", "todo", null)];
    expect(pickTasks(rows, now, new Set()).map((r) => r.id)).toEqual(["T-3"]);
    expect(pickTasks(rows, now, new Set(["T-2"])).map((r) => r.id).sort()).toEqual(["T-1", "T-2", "T-3"]);
  });

  it("keeps a cancelled child, and what is under it, only when pinned", () => {
    const rows = [row("T-1", "todo", null), row("T-2", "cancelled", "T-1"), row("T-3", "done", "T-2", lastWeek)];
    expect(pickTasks(rows, now, new Set()).map((r) => r.id)).toEqual(["T-1"]);
    expect(pickTasks(rows, now, new Set(["T-2"])).map((r) => r.id).sort()).toEqual(["T-1", "T-2", "T-3"]);
  });
});
