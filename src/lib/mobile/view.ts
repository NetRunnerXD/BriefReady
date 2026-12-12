import { clientAttentionCount, openChangeRequests } from "@/lib/projects/client-review";
import { projectDisplayName } from "@/lib/projects/display-name";
import type { PriorityLevel, RequirementStatus } from "@/types/analysis";
import type { ProjectStatus, QuestionResolutionStatus, WorkspaceProject } from "@/types/project";

/**
 * The JSON the Android app reads. It is a compact, stable view of a WorkspaceProject:
 * the app never sees or writes the full project, so the web keeps sole ownership of the
 * project format. The Kotlin models in android/core mirror these shapes.
 */

export interface MobileCounts {
  requirements: number;
  confirmed: number;
  unclear: number;
  missing: number;
  questions: number;
  openQuestions: number;
}

export interface MobileReviewDigest {
  hasLink: boolean;
  reviewerName: string | null;
  clientUpdatedAt: string | null;
  /** Client change requests and answer conflicts the user hasn't dealt with. */
  needsAttention: number;
}

export interface MobileProjectSummary {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  updatedAt: string;
  counts: MobileCounts;
  review: MobileReviewDigest;
}

export interface MobileRequirement {
  id: string;
  title: string;
  description: string;
  category: string;
  status: RequirementStatus;
  priority: PriorityLevel;
  evidence: string | null;
  evidenceVerified: boolean;
  reason: string;
  clientDecision: { decision: "approved" | "changes_requested"; note: string | null; handled: boolean; receivedAt: string } | null;
}

export interface MobileQuestion {
  id: string;
  question: string;
  priority: PriorityLevel;
  impactArea: string;
  whyItMatters: string;
  answerOptions: string[];
  status: QuestionResolutionStatus;
  answer: string | null;
  answeredBy: "client" | "user" | null;
  answeredAt: string | null;
  /** The client answered differently from the user's own answer; the user picks one. */
  clientAnswer: string | null;
  /** Set when the answer is still too vague to quote from. */
  followUp: string | null;
}

export interface MobileReview {
  hasLink: boolean;
  url: string | null;
  reviewerName: string | null;
  clientUpdatedAt: string | null;
  syncedAt: string | null;
  overall: "none" | "awaiting_review" | "approved" | "changes_requested";
  overallChangesHandled: boolean;
  approvedCount: number;
  changeRequests: Array<{ requirementId: string; title: string; note: string | null }>;
  needsAttention: number;
}

export interface MobileComment {
  id: string;
  author: string;
  comment: string;
  createdAt: string;
  targetType: "requirement" | "question" | "general";
}

export interface MobileProjectView extends MobileProjectSummary {
  version: number;
  requestText: string;
  analysisMode: "ai" | "fallback" | null;
  providerLabel: string | null;
  fallbackReason: string | null;
  summary: string;
  requirements: MobileRequirement[];
  questions: MobileQuestion[];
  nextActions: Array<{ id: string; title: string; detail: string; priority: PriorityLevel }>;
  review: MobileReview;
  comments: MobileComment[];
}

const ANSWERED: ReadonlySet<QuestionResolutionStatus> = new Set(["answered", "not_applicable"]);

function counts(project: WorkspaceProject): MobileCounts {
  const reqs = project.analysis?.requirements ?? [];
  const questions = project.analysis?.clarificationQuestions ?? [];
  const states = project.questionStates ?? {};
  return {
    requirements: reqs.length,
    confirmed: reqs.filter((r) => r.status === "confirmed").length,
    unclear: reqs.filter((r) => r.status === "unclear").length,
    missing: reqs.filter((r) => r.status === "missing").length,
    questions: questions.length,
    openQuestions: questions.filter((q) => !ANSWERED.has(states[q.id]?.status ?? "open")).length,
  };
}

/** Client items waiting on the user: open change requests, plus answers that differ from theirs. */
function attention(project: WorkspaceProject): number {
  const conflicts = Object.values(project.questionStates ?? {}).filter((s) => Boolean(s?.clientAnswer)).length;
  return clientAttentionCount(project) + conflicts;
}

export function toMobileSummary(project: WorkspaceProject): MobileProjectSummary {
  return {
    id: project.id,
    name: projectDisplayName({ name: project.name ?? "", editableBrief: project.editableBrief ?? null }),
    description: project.description ?? "",
    status: project.status,
    updatedAt: project.updatedAt,
    counts: counts(project),
    review: {
      hasLink: Boolean(project.shareToken),
      reviewerName: project.clientReview?.reviewerName ?? null,
      clientUpdatedAt: project.clientReview?.clientUpdatedAt ?? null,
      needsAttention: attention(project),
    },
  };
}

export function reviewUrl(origin: string, token: string | undefined): string | null {
  return token ? `${origin.replace(/\/$/, "")}/review/${encodeURIComponent(token)}` : null;
}

export function toMobileView(project: WorkspaceProject, version: number, origin: string): MobileProjectView {
  const summary = toMobileSummary(project);
  const analysis = project.analysis;
  const decisions = project.clientReview?.decisions ?? {};
  const states = project.questionStates ?? {};

  const requirements: MobileRequirement[] = (analysis?.requirements ?? []).map((r) => {
    const d = decisions[r.id];
    return {
      id: r.id,
      title: r.title,
      description: r.description ?? "",
      category: r.category ?? "",
      status: r.status,
      priority: r.priority,
      evidence: r.evidence ?? null,
      evidenceVerified: Boolean(r.evidenceVerified),
      reason: r.reason ?? "",
      clientDecision: d
        ? { decision: d.decision, note: d.note ?? null, handled: Boolean(d.handled), receivedAt: d.receivedAt }
        : null,
    };
  });

  const questions: MobileQuestion[] = (analysis?.clarificationQuestions ?? []).map((q) => {
    const s = states[q.id];
    const answer = s?.answer?.trim() ? s.answer : null;
    return {
      id: q.id,
      question: q.question,
      priority: q.priority,
      impactArea: q.impactArea ?? "",
      whyItMatters: q.whyItMatters ?? "",
      answerOptions: q.answerOptions ?? [],
      status: s?.status ?? "open",
      answer,
      answeredBy: answer ? (s?.answeredBy === "client" ? "client" : "user") : null,
      answeredAt: s?.answeredAt ?? null,
      clientAnswer: s?.clientAnswer ?? null,
      followUp: s?.followUpQuestion ?? null,
    };
  });

  const done = new Set(project.doneActionIds ?? []);
  const nextActions = (analysis?.nextActions ?? [])
    .filter((a) => !done.has(a.id))
    .slice(0, 5)
    .map((a) => ({ id: a.id, title: a.title, detail: a.detail, priority: a.priority }));

  const clientStatus = project.clientReview && (project.status === "approved" || project.status === "changes_requested")
    ? project.status
    : null;
  const overall: MobileReview["overall"] = clientStatus ?? (project.shareToken ? "awaiting_review" : "none");

  const comments: MobileComment[] = (project.clientComments ?? [])
    .filter((c) => c.role === "client")
    .slice(0, 30)
    .map((c) => ({ id: c.id, author: c.author, comment: c.comment, createdAt: c.createdAt, targetType: c.targetType }));

  return {
    ...summary,
    version,
    requestText: project.requestText ?? "",
    analysisMode: analysis?.analysisMode ?? null,
    providerLabel: analysis?.providerLabel ?? null,
    fallbackReason: analysis?.fallbackReason ?? null,
    summary: analysis?.projectSummary ?? project.description ?? "",
    requirements,
    questions,
    nextActions,
    review: {
      hasLink: Boolean(project.shareToken),
      url: reviewUrl(origin, project.shareToken),
      reviewerName: project.clientReview?.reviewerName ?? null,
      clientUpdatedAt: project.clientReview?.clientUpdatedAt ?? null,
      syncedAt: project.clientReview?.syncedAt ?? null,
      overall,
      overallChangesHandled: Boolean(project.clientReview?.overallChangesHandled),
      approvedCount: Object.values(decisions).filter((d) => d.decision === "approved").length,
      changeRequests: openChangeRequests(project).map((c) => ({ requirementId: c.requirementId, title: c.title, note: c.note ?? null })),
      needsAttention: summary.review.needsAttention,
    },
    comments,
  };
}
