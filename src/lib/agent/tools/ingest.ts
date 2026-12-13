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

/** What the client said on the review link that the agent still has to act on. */
export interface ClientFeedback {
  /** Change requests with a note: each becomes a proposed edit to the requirement. */
  changes: Array<{ requirementId: string; title: string; before: string; note: string; receivedAt: string }>;
  /** Change requests with no note: the agent asks what they want changed. */
  vagueChanges: Array<{ requirementId: string; title: string; receivedAt: string }>;
  /** Client answers that differ from the owner's own: the agent asks which one holds. */
  conflicts: Array<{ questionId: string; question: string; ours: string; theirs: string }>;
}

export const conflictQuestionId = (questionId: string) => `conflict-${questionId}`;
export const changeQuestionId = (requirementId: string, receivedAt: string) => `change-${requirementId}-${receivedAt}`;

export function pendingClientFeedback(project: WorkspaceProject): ClientFeedback {
  const requirements = project.analysis?.requirements ?? [];
  const asked = new Set((project.analysis?.clarificationQuestions ?? []).map((q) => q.id));
  const out: ClientFeedback = { changes: [], vagueChanges: [], conflicts: [] };

  for (const [requirementId, d] of Object.entries(project.clientReview?.decisions ?? {})) {
    if (d.decision !== "changes_requested" || d.handled) continue;
    const req = requirements.find((r) => r.id === requirementId);
    if (!req) continue;
    const note = d.note?.trim();
    if (note) out.changes.push({ requirementId, title: req.title, before: req.description, note, receivedAt: d.receivedAt });
    else out.vagueChanges.push({ requirementId, title: req.title, receivedAt: d.receivedAt });
  }

  for (const q of project.analysis?.clarificationQuestions ?? []) {
    const s = project.questionStates[q.id];
    const theirs = s?.clientAnswer?.trim();
    const ours = s?.answer?.trim();
    if (!s || !theirs || !ours || theirs === ours || s.answeredBy === "client") continue;
    if (asked.has(conflictQuestionId(q.id))) continue;
    out.conflicts.push({ questionId: q.id, question: q.question, ours, theirs });
  }
  return out;
}

/** Stores the client's change note as a source and returns the update item that quotes it. */
export function changeRequestItem(
  project: WorkspaceProject,
  change: ClientFeedback["changes"][number],
  after: string,
  now: string
): { project: WorkspaceProject; item: UpdateItem | null } {
  const reviewer = project.clientReview?.reviewerName?.trim() || "Client";
  const source: ProjectSource = {
    id: sourceIdFor("reply", `change-${change.requirementId}`, change.note),
    kind: "reply",
    label: `${reviewer}'s change request: ${change.title}`.slice(0, 200),
    text: change.note,
    createdAt: change.receivedAt || now,
    author: reviewer,
  };
  const next = addSource(project, source);
  const ref = makeEvidenceRef(source, change.note);
  if (!ref) return { project: next, item: null };
  return {
    project: next,
    item: {
      id: `change-${change.requirementId}-${change.receivedAt}`,
      kind: "change_request",
      questionId: "",
      question: `Change requested: ${change.title}`,
      targetRequirementId: change.requirementId,
      targetTitle: change.title,
      before: change.before,
      after,
      quote: ref.quote,
      sourceId: ref.sourceId,
      sourceLabel: source.label,
      start: ref.start,
      end: ref.end,
      answeredBy: reviewer,
    },
  };
}

/** Without a model, the requested change is added to the requirement in the client's words. */
export function appendChange(before: string, note: string): string {
  const base = before.trim().replace(/[.\s]*$/, ".");
  return `${base} Client change: ${note.trim()}`;
}
