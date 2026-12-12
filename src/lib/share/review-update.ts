import crypto from "crypto";
import type { z } from "zod";
import type { SharedReviewPayload } from "@/lib/share/store";
import { CreateShareSchema, keepKnownKeys, MAX_COMMENTS_PER_LINK, UpdateReviewSchema } from "@/lib/share/schema";

export type ReviewUpdateInput = z.infer<typeof UpdateReviewSchema>;
export type CreateShareInput = z.infer<typeof CreateShareSchema>;

/**
 * Applies a client's submission to a review link. Reviewers can answer, approve and
 * comment, but only on items that are in the link. Pure, so the API route and tests share it.
 */
export function applyReviewUpdate(
  existing: SharedReviewPayload,
  update: ReviewUpdateInput,
  now: string = new Date().toISOString()
): { ok: true; next: SharedReviewPayload } | { ok: false; code: "COMMENT_LIMIT" } {
  const comment = update.comment?.trim();
  if (comment && existing.comments.length >= MAX_COMMENTS_PER_LINK) return { ok: false, code: "COMMENT_LIMIT" };

  const questionIds = new Set(existing.clarificationQuestions.map((q) => q.id));
  const requirementIds = new Set(existing.requirements.map((r) => r.id));

  const next: SharedReviewPayload = {
    ...existing,
    clientAnswers: { ...existing.clientAnswers, ...keepKnownKeys(update.questionAnswers, questionIds) },
    clientApprovals: { ...existing.clientApprovals, ...keepKnownKeys(update.requirementApprovals, requirementIds) },
    clientRequirementNotes: Object.fromEntries(
      Object.entries({
        ...(existing.clientRequirementNotes ?? {}),
        ...keepKnownKeys(update.requirementNotes, requirementIds),
      }).filter(([, note]) => note.trim().length > 0)
    ),
    reviewerName: update.clientName,
    clientUpdatedAt: now,
    status: update.overallStatus ?? existing.status,
    comments: comment
      ? [
          {
            id: crypto.randomUUID(),
            targetType: "general" as const,
            author: update.clientName,
            role: "client" as const,
            comment,
            createdAt: now,
          },
          ...existing.comments,
        ]
      : existing.comments,
  };
  return { ok: true, next };
}

/**
 * Builds the stored snapshot for a new or refreshed review link. Earlier client input
 * (answers, approvals, notes, comments) is carried over so a re-share never loses it.
 */
export function buildPublishedPayload(
  data: CreateShareInput,
  token: string,
  previous: SharedReviewPayload | null,
  now: string = new Date().toISOString()
): SharedReviewPayload {
  return {
    token,
    projectId: data.projectId,
    projectName: data.projectName,
    projectDescription: data.projectDescription,
    status: data.status === "draft" ? "awaiting_review" : data.status,
    sharedAt: now,
    requirements: data.requirements,
    clarificationQuestions: data.clarificationQuestions,
    brief: data.brief,
    clientAnswers: previous?.clientAnswers ?? {},
    clientApprovals: previous?.clientApprovals ?? {},
    clientRequirementNotes: previous?.clientRequirementNotes ?? {},
    comments: previous?.comments ?? [],
    reviewerName: previous?.reviewerName,
    clientUpdatedAt: previous?.clientUpdatedAt,
  } as unknown as SharedReviewPayload;
}
