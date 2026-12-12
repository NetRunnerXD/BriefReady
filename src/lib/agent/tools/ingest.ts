import type { ApplyUpdatesDraft, UpdateItem } from "@/types/agent";
import type { ProjectSource } from "@/types/analysis";
import type { WorkspaceProject } from "@/types/project";
import { addSource, getProjectSources, makeEvidenceRef, sourceIdFor } from "@/lib/analysis/sources";

/**
 * Turns client answers that came in through the review link into update items. Every item
 * quotes the client's answer exactly, from a stored source; the answer text is stored as a
 * source first. The returned project only gains sources; nothing in the brief changes until
 * the owner approves the items.
 */
export function ingestClientAnswers(
  project: WorkspaceProject,
  now: string
): { project: WorkspaceProject; draft: ApplyUpdatesDraft } {
  let next = project;
  const items: UpdateItem[] = [];
  const leftOpen: ApplyUpdatesDraft["leftOpen"] = [];
  const questions = project.analysis?.clarificationQuestions ?? [];
  const requirements = project.analysis?.requirements ?? [];
  const reviewer = project.clientReview?.reviewerName?.trim() || "Client";

  for (const q of questions) {
    const state = project.questionStates[q.id];
    if (!state || state.answeredBy !== "client" || state.status !== "answered") continue;
    const answer = state.answer.trim();
    if (!answer) continue;
    const proposal = state.proposedUpdate;

    if (!proposal) {
      // A vague answer ("not sure yet") is recorded but changes nothing; the owner sees it.
      if (state.followUpQuestion) {
        leftOpen.push({ questionId: q.id, question: q.question, answer, reason: "The answer doesn't settle it yet." });
      }
      continue;
    }
    if (proposal.status !== "pending") continue;

    const source: ProjectSource = {
      id: sourceIdFor("client_answer", q.id, answer),
      kind: "client_answer",
      label: `${reviewer}'s answer: ${q.question}`.slice(0, 200),
      text: answer,
      createdAt: state.answeredAt ?? now,
      author: reviewer,
      questionId: q.id,
    };
    next = addSource(next, source);
    const ref = makeEvidenceRef(source, answer);
    if (!ref) {
      leftOpen.push({ questionId: q.id, question: q.question, answer, reason: "The answer couldn't be quoted exactly." });
      continue;
    }
    const target = requirements.find((r) => r.id === proposal.targetRequirementId);
    items.push({
      id: proposal.id,
      questionId: q.id,
      question: q.question,
      targetRequirementId: proposal.targetRequirementId,
      targetTitle: proposal.targetTitle,
      before: target ? target.description : null,
      after: proposal.proposedDescription,
      quote: ref.quote,
      sourceId: ref.sourceId,
      sourceLabel: source.label,
      start: ref.start,
      end: ref.end,
      answeredBy: reviewer,
    });
  }
  return { project: next, draft: { items, leftOpen } };
}

/** Sources stored on the project, for verifying update items before they are applied. */
export function sourcesOf(project: WorkspaceProject): ProjectSource[] {
  return getProjectSources(project);
}
