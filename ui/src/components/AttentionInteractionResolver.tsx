import { useMemo, type ComponentProps } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import type { Agent } from "@paperclipai/shared";
import { issuesApi } from "../api/issues";
import { queryKeys } from "../lib/queryKeys";
import {
  isIssueThreadInteraction,
  type AskUserQuestionsAnswer,
  type IssueThreadInteraction,
  type RequestCheckboxConfirmationInteraction,
  type RequestConfirmationInteraction,
  type RequestItemVerdictValue,
  type SuggestTasksInteraction,
} from "../lib/issue-thread-interactions";
import { IssueThreadInteractionCard } from "./IssueThreadInteractionCard";
import { TaskChatCompactInteractionCard } from "./task-chat/TaskChatCompactInteractionCard";

interface AttentionInteractionResolverProps {
  companyId: string;
  issueId: string;
  interactionId: string;
  agentMap?: Map<string, Agent>;
  currentUserId?: string | null;
  userLabelMap?: ReadonlyMap<string, string> | null;
  /** Called after a resolution so the parent can refresh the feed. */
  onResolved?: () => void;
  /**
   * "thread" (default): the issue thread's card. "compact": the task chat's card with no title row of its
   * own, and "Answer" on a question form whose agent set no submit label. The Command center's Close-up uses it.
   */
  card?: "thread" | "compact";
}

export function replaceResolvedInteraction(
  current: IssueThreadInteraction[] | undefined,
  resolvedInteraction: IssueThreadInteraction,
): IssueThreadInteraction[] {
  const existing = current ?? [];
  const index = existing.findIndex((entry) => entry.id === resolvedInteraction.id);
  if (index < 0) return [...existing, resolvedInteraction];
  return existing.map((entry, entryIndex) =>
    entryIndex === index ? resolvedInteraction : entry,
  );
}

/**
 * Lazily fetches the full issue-thread interaction referenced by an attention
 * row and renders the existing {@link IssueThreadInteractionCard} inline, so
 * confirmations and questions are answerable in-row without leaving the queue
 * (converged PAP-12628). Reviews never reach here — they deep-link.
 */
export function AttentionInteractionResolver({
  companyId,
  issueId,
  interactionId,
  agentMap,
  currentUserId,
  userLabelMap,
  onResolved,
  card = "thread",
}: AttentionInteractionResolverProps) {
  const queryClient = useQueryClient();

  const { data: interactions, isLoading, error } = useQuery({
    queryKey: queryKeys.issues.interactions(issueId),
    queryFn: () => issuesApi.listInteractions(issueId),
    enabled: !!issueId,
  });

  const interaction = useMemo<IssueThreadInteraction | null>(() => {
    const match = (interactions ?? []).find((entry) => entry.id === interactionId);
    return match && isIssueThreadInteraction(match) ? match : null;
  }, [interactions, interactionId]);

  const invalidate = (resolvedInteraction?: IssueThreadInteraction) => {
    // The accept route returns the fully stitched interaction (including
    // secretProposal.executed/failed). Put that receipt in the cache before
    // invalidating so the attention surface never flashes a generic Accepted
    // state while the refetch catches up.
    if (resolvedInteraction) {
      queryClient.setQueryData<IssueThreadInteraction[] | undefined>(
        queryKeys.issues.interactions(issueId),
        (current) => replaceResolvedInteraction(current, resolvedInteraction),
      );
    }
    queryClient.invalidateQueries({ queryKey: queryKeys.issues.interactions(issueId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.attention(companyId) });
    onResolved?.();
  };

  const acceptMutation = useMutation({
    mutationFn: (input: {
      interaction: SuggestTasksInteraction | RequestConfirmationInteraction | RequestCheckboxConfirmationInteraction;
      selectedClientKeys?: string[];
      selectedOptionIds?: string[];
      rememberAction?: boolean;
    }) =>
      issuesApi.acceptInteraction(issueId, input.interaction.id, {
        selectedClientKeys: input.selectedClientKeys,
        selectedOptionIds: input.selectedOptionIds,
        rememberAction: input.rememberAction,
      }),
    onSuccess: invalidate,
  });

  const rejectMutation = useMutation({
    mutationFn: (input: { interactionId: string; reason?: string }) =>
      issuesApi.rejectInteraction(issueId, input.interactionId, input.reason),
    onSuccess: invalidate,
  });

  const respondMutation = useMutation({
    mutationFn: (input: { interactionId: string; answers: AskUserQuestionsAnswer[] }) =>
      issuesApi.respondToInteraction(issueId, input.interactionId, { answers: input.answers }),
    onSuccess: invalidate,
  });

  const cancelMutation = useMutation({
    mutationFn: (input: { interactionId: string }) =>
      issuesApi.cancelInteraction(issueId, input.interactionId),
    onSuccess: invalidate,
  });

  const verdictsMutation = useMutation({
    mutationFn: (input: {
      interactionId: string;
      verdicts: { id: string; verdict: RequestItemVerdictValue; reason?: string }[];
    }) => issuesApi.submitInteractionVerdicts(issueId, input.interactionId, input.verdicts),
    onSuccess: invalidate,
  });

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading decision…
      </div>
    );
  }

  if (error || !interaction) {
    return (
      <p className="py-3 text-xs text-muted-foreground">
        This decision is no longer available — it may have been resolved elsewhere.
      </p>
    );
  }

  const handlers: Omit<ComponentProps<typeof IssueThreadInteractionCard>, "interaction"> = {
    agentMap,
    currentUserId,
    userLabelMap,
    onAcceptInteraction: (target, selectedClientKeys, selectedOptionIds, rememberAction) =>
      acceptMutation.mutateAsync({ interaction: target, selectedClientKeys, selectedOptionIds, rememberAction }).then(() => undefined),
    onRejectInteraction: (target, reason) =>
      rejectMutation.mutateAsync({ interactionId: target.id, reason }).then(() => undefined),
    onSubmitInteractionAnswers: (target, answers) =>
      respondMutation.mutateAsync({ interactionId: target.id, answers }).then(() => undefined),
    onCancelInteraction: (target) =>
      cancelMutation.mutateAsync({ interactionId: target.id }).then(() => undefined),
    onSubmitInteractionVerdicts: (target, verdicts) =>
      verdictsMutation.mutateAsync({ interactionId: target.id, verdicts }).then(() => undefined),
  };

  if (card === "compact") {
    return (
      <div className="cc-compact-card" data-kind={interaction.kind}>
        <TaskChatCompactInteractionCard presentation="takeover" interaction={withAnswerLabel(interaction)} {...handlers} />
      </div>
    );
  }
  return <IssueThreadInteractionCard interaction={interaction} {...handlers} />;
}

/** A question form whose agent set no submit label says "Answer" instead of "Submit answers". */
function withAnswerLabel(interaction: IssueThreadInteraction): IssueThreadInteraction {
  if (interaction.kind !== "ask_user_questions") return interaction;
  const { payload } = interaction;
  if (payload.questionSet) {
    return payload.questionSet.submitLabel ? interaction : { ...interaction, payload: { ...payload, questionSet: { ...payload.questionSet, submitLabel: "Answer" } } };
  }
  return payload.submitLabel ? interaction : { ...interaction, payload: { ...payload, submitLabel: "Answer" } };
}
