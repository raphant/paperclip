import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Agent } from "@paperclipai/shared";
import { AgentAvatar } from "../AgentAvatar";
import { AttentionInteractionResolver } from "../AttentionInteractionResolver";
import { ApprovalResolver } from "../AttentionQueueRow";
import { DecisionResolver } from "../DecisionResolver";
import { Link } from "../../lib/router";
import { hhmm, reviewKind, reviewMax, reviewRound, spanText, zoneName, type CcAgent, type CcTask, type NeedRow } from "./model";

/*
 * The Close-up's "Needs you" card (mock `needView`): the kicker and how long it has waited, the question, who
 * asked and when, what it holds, then the answer control, which shows the question itself (a review card shows
 * it as a heading). The control is the app's own resolver for the item's `sourceKind`, used directly (not `AttentionQueueRow`, which always adds a Dismiss menu):
 * `issue_thread_interaction` → AttentionInteractionResolver with the task chat's card (`card="compact"`; the
 * `.cc-compact-card` styles in command-center.css make a one-question form read like the mock), `decision` → DecisionResolver, `approval` →
 * ApprovalResolver. A `review` item gets a read-only card: the reviewer's last comment, the Gate 1 round, and
 * "Open <id> →"; Pass and Send back stay on the task page. Used by CloseUp.
 */

/** What the Close-up's actions call. The page passes the real API; the story passes fakes. */
export type CloseUpActions = {
  companyId: string;
  /** Full agents for the resolvers' names; may be empty. */
  agentMap: Map<string, Agent>;
  /** Posts `body` as a comment on the task. */
  steer: (issueId: string, body: string) => Promise<void>;
  /** Retries a failed run; throws with the server's message when it is refused. */
  retry: (agentId: string, runId: string) => Promise<void>;
  /** Reads today's activity again, after an answer made here (the day view and the since line list it). */
  refreshDay: () => void;
  /** The newest comment an agent wrote on the task, or null. */
  lastAgentComment: (issueId: string) => Promise<{ agentId: string | null; body: string } | null>;
};

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

function ReviewBody({ need, task, agents, actions }: { need: NeedRow; task: CcTask | undefined; agents: Map<string, CcAgent>; actions: CloseUpActions }) {
  const issueId = need.issueId;
  const last = useQuery({
    queryKey: ["command-center", "last-agent-comment", issueId],
    queryFn: () => actions.lastAgentComment(issueId!),
    enabled: !!issueId,
    staleTime: 60_000,
  });
  const gate = reviewKind(need.item) === "Gate 1";
  const who = last.data?.agentId ? agents.get(last.data.agentId)?.name ?? "The agent" : "The agent";
  const brief = last.data?.body.trim().split("\n").find((l) => l.trim())?.replace(/^#+\s*/, "");
  return (
    <div className="cc-act">
      {brief && <div className="cc-brief" data-testid="cc-review-brief"><b>{who}'s last comment.</b> {brief}</div>}
      {gate && <div className="cc-sub" data-testid="cc-review-round">Round {reviewRound(need.item)}{reviewMax(need.item) ? ` of ${reviewMax(need.item)}` : ""}. Your move resets the count to 0.</div>}
      <div className="cc-row">
        {task && <Link className="cc-btn" to={`/issues/${task.identifier}`} disableIssueQuicklook data-testid="cc-need-open">Open {task.identifier} →</Link>}
      </div>
      <div className="cc-hint">Pass and Send back are on the task page.</div>
    </div>
  );
}

/** The answer row that command-center.css pins to the bottom on the phone (the app's card has no hook of its own). */
const PINNED_ROW = '.cc-compact-card .tc-question-page > div:last-child, .cc-compact-card[data-kind="request_confirmation"] > article > div:last-child > div > div:last-child';

/**
 * Keeps `--cc-row-h` on the element at the pinned answer row's height, so the error line after a refused answer
 * pins just above that row (command-center.css). The row is 60 px, or taller when long labels wrap.
 */
function usePinnedRowHeight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const row = el.querySelector<HTMLElement>(PINNED_ROW);
      if (row) el.style.setProperty("--cc-row-h", `${row.offsetHeight}px`);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return ref;
}

export function NeedCard({ need, now, task, agents, identifierOf, actions, onAnswered }: {
  need: NeedRow;
  now: number;
  /** The task the item is on. */
  task: CcTask | undefined;
  agents: Map<string, CcAgent>;
  identifierOf: (taskId: string) => string;
  actions: CloseUpActions;
  /** Called once the item is answered, for the toast. */
  onAnswered: () => void;
}) {
  const { item } = need;
  const resolverRef = usePinnedRowHeight();
  const from = need.holds[0] ? agents.get(need.holds[0]) : undefined;
  const review = item.sourceKind === "review";
  const asked = Date.parse(need.askedAt);
  let body: React.ReactNode = null;
  if (review) body = <ReviewBody need={need} task={task} agents={agents} actions={actions} />;
  else if (item.sourceKind === "issue_thread_interaction") {
    const issueId = str(item.subject.metadata?.issueId) ?? item.relatedIssue?.id;
    body = issueId
      ? <AttentionInteractionResolver companyId={actions.companyId} issueId={issueId} interactionId={item.subject.id} agentMap={actions.agentMap} onResolved={onAnswered} card="compact" />
      : <div className="cc-hint">This card has no task. Open it from the inbox.</div>;
  } else if (item.sourceKind === "decision") {
    body = <DecisionResolver companyId={actions.companyId} decisionId={item.subject.id} originIssue={item.relatedIssue} agentMap={actions.agentMap} onResolved={onAnswered} />;
  } else if (item.sourceKind === "approval") {
    body = <ApprovalResolver item={item} companyId={actions.companyId} toggle={null} />;
  }
  return (
    <div className="cc-act cc-need" data-testid="cc-need-card" data-kind={item.sourceKind}>
      <div className="cc-kick"><span className="cc-dot ping" />Needs you<span className="w">{spanText(now - asked)}</span></div>
      {/* the resolvers show the question themselves */}
      {review && <h2>{need.question}</h2>}
      <div className="cc-sub">
        {from && <AgentAvatar agent={from} appearance={from.appearance} icon={from.icon} name={from.name} size={20} pose="listening" />}
        <span>{from?.name ?? "An agent"} {review ? "waits since" : "asked at"} {hhmm(asked)} {zoneName(asked)}</span>
      </div>
      {(need.holds.length > 0 || need.blockedIds.length > 0) && (
        <div className="cc-holds">
          {need.holds.map((a) => <span key={a} className="cc-chip">{agents.get(a)?.name ?? "An agent"} waits</span>)}
          {need.blockedIds.length > 0 && <span className="cc-chip red">{need.blockedIds.length} blocked: {need.blockedIds.map(identifierOf).join(", ")}</span>}
        </div>
      )}
      <div className="cc-resolver" ref={resolverRef}>{body}</div>
      {!review && task && <div className="cc-hint"><Link className="cc-lnk" to={`/issues/${task.identifier}`} disableIssueQuicklook data-testid="cc-need-open">Open {task.identifier} →</Link></div>}
    </div>
  );
}
