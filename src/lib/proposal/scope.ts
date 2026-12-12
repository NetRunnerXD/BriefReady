import type { ClarificationQuestion, RequirementItem } from "@/types/analysis";
import type { WorkspaceProject } from "@/types/project";
import type { ScopeEvidence, ScopeItem, ScopeRole } from "@/types/proposal";
import { locateEvidence } from "@/lib/analysis/evidence-spans";

/** Answers that say "we don't need this". */
const NEGATIVE_ANSWER = /^\s*(no\b|nope\b|not needed\b|not required\b|none\b|n\/a\b|skip\b|we don'?t need\b|not for now\b|not in this phase\b)/i;

/** The client writes it, provides it or handles it themselves. */
const CLIENT_DOES_IT = /\b(we|we'll|we will|our (?:team|marketing|staff|designer)|i will|i'll)\b[^.]{0,40}\b(provide|write|supply|send|handle|create|take care)/i;
const WE_DO_IT = /\b(you|your team)\b[^.]{0,40}\b(write|create|supply|handle|take care)|\bwrite it for us\b|\bneed (?:a )?copywrit/i;

function roleForQuestion(question: string, answer: string): ScopeRole {
  if (NEGATIVE_ANSWER.test(answer)) return "excluded";
  if (/\bbudget\b|\bspend\b|\bcost range\b/i.test(question)) return "budget";
  if (/launch date|deadline|milestone|timeline|go[- ]live|target date|when do you need/i.test(question)) return "deadline";
  if (/criteria|sign[- ]?off|acceptance|ready for launch/i.test(question)) return "acceptance";
  if (/who will (?:write|supply|provide)|supply the (?:website )?(?:text|copy|content|photos)|provide (?:the )?(?:text|copy|content|photos)/i.test(question)) {
    return WE_DO_IT.test(answer) && !CLIENT_DOES_IT.test(answer) ? "build" : "client_responsibility";
  }
  return "build";
}

function roleForRequirement(r: RequirementItem, wontHave: boolean): ScopeRole {
  if (wontHave) return "excluded";
  switch (r.category) {
    case "Budget":
      return "budget";
    case "Deadline and milestones":
      return "deadline";
    case "Acceptance criteria":
      return "acceptance";
    case "Client responsibilities":
      return "client_responsibility";
    case "Content and assets":
      return CLIENT_DOES_IT.test(`${r.description} ${r.evidence ?? ""}`) ? "client_responsibility" : "build";
    default:
      return "build";
  }
}

function requestEvidence(project: WorkspaceProject, r: RequirementItem): ScopeEvidence | null {
  if (!r.evidence?.trim()) return null;
  const source = project.analysis?.originalRequest || project.requestText;
  const found = locateEvidence(source, r.evidence, [], { start: r.evidenceStart, end: r.evidenceEnd });
  return {
    kind: "request",
    quote: found ? source.slice(found.start, found.end) : r.evidence,
    verified: Boolean(found) && r.evidenceVerified !== false,
    requirementId: r.id,
  };
}

function answerEvidence(project: WorkspaceProject, q: ClarificationQuestion): ScopeEvidence | null {
  const st = project.questionStates[q.id];
  if (!st || st.status !== "answered" || !st.answer.trim()) return null;
  return {
    kind: "client_answer",
    quote: st.answer.trim(),
    // The answer is stored as recorded; it is the client's words or the user's record of them.
    verified: true,
    recordedBy: st.answeredBy === "client" ? "client" : "user",
    questionId: q.id,
    question: q.question,
    requirementId: st.relatedRequirementId,
  };
}

const GENERIC_TITLE = /^(scope\s*&\s*(effort|clarity)|project brief|general|other)$/i;

/** A readable title for an answer that isn't tied to a requirement. */
function answerTitle(project: WorkspaceProject, q: ClarificationQuestion): string {
  const missing = project.analysis?.missingInformation.find((m) => m.question === q.question);
  if (missing) return missing.field;
  const ambiguity = project.analysis?.ambiguities.find((a) => a.question === q.question);
  if (ambiguity) return `What "${ambiguity.phrase}" means`;
  const st = project.questionStates[q.id];
  const target = st?.proposedUpdate?.targetTitle;
  if (target && !GENERIC_TITLE.test(target)) return target;
  const words = q.question.replace(/\?.*$/, "").trim().slice(0, 100);
  return words.length > 0 ? words : "Client answer";
}

/**
 * The confirmed scope the proposal is built from: confirmed requirements, client answers the user
 * applied to the brief, and items the user added to the brief. Each carries its evidence.
 * Pending answers and unclear or missing requirements are left out.
 */
export function collectScope(project: WorkspaceProject): ScopeItem[] {
  const analysis = project.analysis;
  if (!analysis) return [];
  const items: ScopeItem[] = [];
  const questions = analysis.clarificationQuestions;

  // Answers already applied to a requirement count as evidence for that requirement.
  const appliedByReq = new Map<string, ScopeEvidence[]>();
  const usedQuestionIds = new Set<string>();
  for (const q of questions) {
    const st = project.questionStates[q.id];
    const target = st?.proposedUpdate?.status === "approved" ? st.proposedUpdate.targetRequirementId : undefined;
    if (!target) continue;
    const ev = answerEvidence(project, q);
    if (!ev) continue;
    appliedByReq.set(target, [...(appliedByReq.get(target) ?? []), ev]);
    usedQuestionIds.add(q.id);
  }

  for (const r of analysis.requirements) {
    if (r.status !== "confirmed") continue;
    const wontHave = project.requirementMeta[r.id]?.moscow === "wont_have";
    const evidence = [requestEvidence(project, r), ...(appliedByReq.get(r.id) ?? [])].filter(
      (e): e is ScopeEvidence => Boolean(e)
    );
    items.push({
      id: r.id,
      title: r.title,
      text: r.description,
      role: roleForRequirement(r, wontHave),
      evidence,
      hasClientQuote: evidence.some((e) => e.verified && e.kind !== "user"),
    });
  }

  for (const q of questions) {
    if (usedQuestionIds.has(q.id)) continue;
    const st = project.questionStates[q.id];
    // Only answers the user applied to the brief are scope; pending ones wait for review.
    if (st?.status !== "answered" || st.proposedUpdate?.status !== "approved") continue;
    const ev = answerEvidence(project, q);
    if (!ev) continue;
    items.push({
      id: `answer:${q.id}`,
      title: answerTitle(project, q),
      text: ev.quote,
      role: roleForQuestion(q.question, ev.quote),
      evidence: [ev],
      hasClientQuote: true,
    });
  }

  const brief = project.editableBrief;
  if (brief) {
    const reqTitles = new Set(analysis.requirements.map((r) => r.title.trim().toLowerCase()));
    const source = analysis.originalRequest || project.requestText;
    for (const item of [...brief.confirmedFeatures, ...brief.confirmedDeliverables]) {
      if (item.source !== "user_added" || !item.text.trim()) continue;
      if (reqTitles.has(item.text.trim().toLowerCase())) continue;
      const quote = item.evidence?.trim();
      const found = quote ? locateEvidence(source, quote) : null;
      const evidence: ScopeEvidence[] = quote
        ? [{ kind: found ? "request" : "user", quote: found ? source.slice(found.start, found.end) : quote, verified: Boolean(found) }]
        : [];
      items.push({
        id: `brief:${item.id}`,
        title: item.text.trim().slice(0, 120),
        text: item.text.trim(),
        role: "build",
        evidence,
        hasClientQuote: evidence.some((e) => e.verified && e.kind !== "user"),
      });
    }
  }

  return items;
}

/** FNV-1a over the parts of the scope that change the price. */
export function scopeFingerprint(scope: ScopeItem[]): string {
  const canonical = [...scope]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((s) => `${s.id}\u0001${s.role}\u0001${s.text.trim()}`)
    .join("\u0002");
  let h = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
