import type { WorkspaceProject } from "@/types/project";
import { recheckConsistency } from "@/lib/projects/workspace-actions";
import { findUnverifiedEvidence } from "@/lib/analysis/sources";
import { openQuestions, questionsFromContradictions } from "./drafting";

export type ConsistencyVerdict = "gaps_waiting" | "gaps_new_round" | "clean";

export interface ConsistencyReport {
  project: WorkspaceProject;
  verdict: ConsistencyVerdict;
  openContradictions: number;
  duplicateGroups: number;
  openRisks: number;
  /** Open questions the client was already asked and hasn't answered. */
  awaitingClient: string[];
  /** Open questions or contradictions nobody has asked about yet. */
  notYetAsked: number;
  unverifiedEvidence: number;
}

/**
 * The check after every applied batch: re-runs the rule-based contradiction, duplicate and
 * risk checks and decides whether the brief is ready for sign-off.
 */
export function assessConsistency(project: WorkspaceProject, askedQuestionIds: readonly string[]): ConsistencyReport {
  const checked = recheckConsistency(project);
  const asked = new Set(askedQuestionIds);
  const open = openQuestions(checked);
  const awaitingClient = open.filter((q) => asked.has(q.id)).map((q) => q.id);
  const notAskedQuestions = open.filter((q) => !asked.has(q.id)).length;
  const newFromContradictions = questionsFromContradictions(checked).length;
  const notYetAsked = notAskedQuestions + newFromContradictions;

  const verdict: ConsistencyVerdict = notYetAsked > 0 ? "gaps_new_round" : awaitingClient.length > 0 ? "gaps_waiting" : "clean";
  return {
    project: checked,
    verdict,
    openContradictions: checked.contradictions.filter((c) => c.resolutionStatus === "open").length,
    duplicateGroups: checked.duplicateGroups.filter((g) => g.status === "pending").length,
    openRisks: checked.risks.filter((r) => r.status === "open").length,
    awaitingClient,
    notYetAsked,
    unverifiedEvidence: findUnverifiedEvidence(checked).length,
  };
}
