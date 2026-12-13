import { REVIEW_LINK_PLACEHOLDER, type EmailTone, type SendEmailDraft, type SendPurpose } from "@/types/agent";
import type { ClarificationQuestion } from "@/types/analysis";
import type { WorkspaceProject } from "@/types/project";
import { isSameQuestion } from "@/lib/analysis/enrich";
import { projectDisplayName } from "@/lib/projects/display-name";
import { clientFacingText } from "@/lib/share/client-text";

/** Questions the client still has to answer. Questions the owner answered or deferred are left out. */
export function openQuestions(project: WorkspaceProject): ClarificationQuestion[] {
  return (project.analysis?.clarificationQuestions ?? []).filter((q) => {
    const state = project.questionStates[q.id];
    return !state || state.status === "open";
  });
}

/**
 * Questions that open contradictions suggest and that aren't already asked. They join the
 * project only when the owner approves the round that asks them.
 */
export function questionsFromContradictions(project: WorkspaceProject): SendEmailDraft["newQuestions"] {
  const existing = project.analysis?.clarificationQuestions ?? [];
  const out: SendEmailDraft["newQuestions"] = [];
  for (const c of project.contradictions) {
    if (c.resolutionStatus !== "open" || !c.suggestedQuestion.trim()) continue;
    const text = c.suggestedQuestion.trim();
    if (existing.some((q) => isSameQuestion(q.question, text)) || out.some((q) => isSameQuestion(q.question, text))) continue;
    out.push({
      id: `agent-${c.id}`,
      question: text,
      whyItMatters: c.potentialImpact || c.explanation,
      relatedRequirementIds: c.relatedRequirementIds,
    });
  }
  return out;
}

/** Requirements changed at the client's request that no email has told them about yet. */
export function changesToAnnounce(project: WorkspaceProject): Array<{ id: string; title: string }> {
  const requirements = project.analysis?.requirements ?? [];
  return Object.entries(project.clientReview?.decisions ?? {})
    .filter(([, d]) => d.decision === "changes_requested" && d.resolution === "applied" && !d.announced)
    .map(([id]) => ({ id, title: requirements.find((r) => r.id === id)?.title ?? "" }))
    .filter((c) => c.title);
}

function changesLines(changes: Array<{ title: string }>, tone: EmailTone | undefined): string[] {
  if (!changes.length) return [];
  const head = pick(tone, {
    friendly: "I've made the changes you asked for:",
    formal: "I have made the changes you requested:",
    brief: "Changed as you asked:",
  });
  return [head, ...changes.map((c) => `- ${clientFacingText(c.title)}`), ""];
}

/** How the owner wants emails to read. All optional, so older callers get the friendly default. */
export interface EmailStyle {
  tone?: EmailTone;
  signature?: string;
  maxListed?: number;
}

function greeting(project: WorkspaceProject, tone: EmailTone = "friendly"): string {
  // The name the client gave on the review page, once they have used it.
  const name = project.clientReview?.reviewerName?.trim();
  if (tone === "formal") return name ? `Dear ${name},` : "Hello,";
  return name ? `Hi ${name},` : "Hi,";
}

function signOff(ownerName: string, style: EmailStyle = {}): string {
  if (style.signature?.trim()) return style.signature.trim();
  const word = style.tone === "formal" ? "Kind regards" : "Thanks";
  return ownerName.trim() ? `${word},\n${ownerName.trim()}` : word;
}

const MAX_LISTED = 8;

/** The same message in each tone. */
function pick(tone: EmailTone | undefined, lines: Record<EmailTone, string>): string {
  return lines[tone ?? "friendly"];
}

/**
 * The email for a round of questions. Deterministic: no model writes client-facing text in
 * the MVP. The questions themselves live on the review link, which replaces the placeholder.
 */
export function draftQuestionEmail(
  project: WorkspaceProject,
  options: { round: number; ownerName: string; recipient: string } & EmailStyle
): SendEmailDraft | null {
  const questions = openQuestions(project);
  const newQuestions = questionsFromContradictions(project);
  const all = [...questions.map((q) => q.question), ...newQuestions.map((q) => q.question)];
  if (all.length === 0) return null;

  const max = options.maxListed ?? MAX_LISTED;
  const name = projectDisplayName(project);
  const listed = all.slice(0, max).map((q, i) => `${i + 1}. ${clientFacingText(q)}`);
  const more = all.length > max ? `\n...and ${all.length - max} more on the review page.` : "";
  const intro =
    options.round === 0
      ? pick(options.tone, {
          friendly: `Thanks for the details on ${name}. Before I put together a quote, a few points would help me get it right:`,
          formal: `Thank you for the details on ${name}. Before I prepare a quote, could you clarify the following points?`,
          brief: `A few questions on ${name} before I quote:`,
        })
      : pick(options.tone, {
          friendly: `Thanks for your answers. A few points are still open on ${name}:`,
          formal: `Thank you for your answers. A few points on ${name} remain open:`,
          brief: `Still open on ${name}:`,
        });
  const linkLine = pick(options.tone, {
    friendly: `You can answer them here, in any order: ${REVIEW_LINK_PLACEHOLDER}`,
    formal: `You can answer them on this page, in any order: ${REVIEW_LINK_PLACEHOLDER}`,
    brief: `Answer here: ${REVIEW_LINK_PLACEHOLDER}`,
  });

  const changes = options.round === 0 ? [] : changesToAnnounce(project);
  const body = [
    greeting(project, options.tone),
    "",
    ...changesLines(changes, options.tone),
    changes.length ? pick(options.tone, { friendly: "A few points still need your answer:", formal: "A few points still need your answer:", brief: "Still open:" }) : intro,
    "",
    listed.join("\n") + more,
    "",
    linkLine,
    "",
    signOff(options.ownerName, options),
  ].join("\n");

  return {
    purpose: "questions",
    recipient: options.recipient,
    subject:
      options.round === 0
        ? pick(options.tone, { friendly: `A few questions about ${name}`, formal: `Questions regarding ${name}`, brief: `Questions: ${name}` })
        : `Follow-up questions: ${name}`,
    body,
    questionIds: questions.map((q) => q.id),
    newQuestions,
    announcedRequirementIds: changes.map((c) => c.id),
  };
}

export function draftSignoffEmail(
  project: WorkspaceProject,
  options: { ownerName: string; recipient: string } & EmailStyle
): SendEmailDraft {
  const name = projectDisplayName(project);
  const changes = changesToAnnounce(project);
  return {
    purpose: "signoff",
    recipient: options.recipient,
    subject: changes.length ? `Brief updated with your changes: ${name}` : `Brief ready to sign off: ${name}`,
    body: [
      greeting(project, options.tone),
      "",
      ...changesLines(changes, options.tone),
      changes.length
        ? pick(options.tone, {
            friendly: `Could you look over the updated brief for ${name} and approve it, or tell me what else to change?`,
            formal: `Please review the updated brief for ${name} and either approve it or let me know what else should change.`,
            brief: `Please approve the updated brief for ${name}, or tell me what else to change.`,
          })
        : pick(options.tone, {
        friendly: `The brief for ${name} is up to date with your answers. Could you look it over and approve it, or tell me what to change?`,
        formal: `The brief for ${name} now reflects your answers. Please review it and either approve it or let me know what should change.`,
        brief: `The brief for ${name} is ready. Please approve it or tell me what to change.`,
      }),
      "",
      `It's here: ${REVIEW_LINK_PLACEHOLDER}`,
      "",
      signOff(options.ownerName, options),
    ].join("\n"),
    questionIds: [],
    newQuestions: [],
    announcedRequirementIds: changes.map((c) => c.id),
  };
}

export function draftNudgeEmail(
  project: WorkspaceProject,
  options: { ownerName: string; recipient: string; purpose: SendPurpose } & EmailStyle
): SendEmailDraft {
  const name = projectDisplayName(project);
  const what = options.purpose === "signoff" ? "the brief" : "the open questions";
  return {
    purpose: "nudge",
    recipient: options.recipient,
    subject: `Following up: ${name}`,
    body: [
      greeting(project, options.tone),
      "",
      pick(options.tone, {
        friendly: `Just checking in on ${what} for ${name}. Whenever you have a moment, the page is here: ${REVIEW_LINK_PLACEHOLDER}`,
        formal: `I'm following up on ${what} for ${name}. When convenient, you can find them here: ${REVIEW_LINK_PLACEHOLDER}`,
        brief: `A reminder about ${what} for ${name}: ${REVIEW_LINK_PLACEHOLDER}`,
      }),
      "",
      signOff(options.ownerName, options),
    ].join("\n"),
    questionIds: [],
    newQuestions: [],
  };
}

/** Puts the real review link in place of the placeholder. */
export function fillReviewLink(text: string, url: string): string {
  return text.split(REVIEW_LINK_PLACEHOLDER).join(url);
}
