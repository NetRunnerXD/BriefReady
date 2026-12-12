"use client";

import { useState } from "react";
import { Bell, BellRing, Check, MessageSquare, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { openChangeRequests, type ClientChangeRequest } from "@/lib/projects/client-review";
import type { WorkspaceProject } from "@/types/project";

export function timeAgo(iso: string | undefined, now: number = Date.now()): string {
  if (!iso) return "";
  const mins = Math.round((now - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

const STATUS: Record<WorkspaceProject["status"], { label: string; tone: string }> = {
  draft: { label: "Not shared yet", tone: "bg-sunk text-graphite" },
  awaiting_review: { label: "Waiting for the client", tone: "bg-sunk text-graphite" },
  changes_requested: { label: "Changes requested", tone: "bg-unclear-wash text-unclear" },
  approved: { label: "Approved by the client", tone: "bg-confirmed-wash text-confirmed" },
};

interface ClientReviewPanelProps {
  project: WorkspaceProject;
  checking: boolean;
  error: string | null;
  canAlert: boolean;
  onCheck: () => void;
  onOpenQuestions: (ids: string[]) => void;
  onEnableAlerts: () => void;
  onOpenRequirement: (id: string) => void;
  onMarkHandled: (id: string) => void;
  onMarkAllHandled: () => void;
}

/** The client's side of the review link: their status, change requests and comments. */
export function ClientReviewPanel({
  project,
  checking,
  error,
  canAlert,
  onCheck,
  onOpenQuestions,
  onEnableAlerts,
  onOpenRequirement,
  onMarkHandled,
  onMarkAllHandled,
}: ClientReviewPanelProps) {
  const [showAllComments, setShowAllComments] = useState(false);
  const review = project.clientReview;
  const requests = openChangeRequests(project);
  const overallOpen = project.status === "changes_requested" && !review?.overallChangesHandled;
  const needsAttention = requests.length > 0 || overallOpen;
  const status = STATUS[project.status];
  const reviewer = review?.reviewerName?.trim() || "The client";

  const pickIds = Object.values(project.questionStates)
    .filter((s) => s.clientAnswer)
    .map((s) => s.questionId);
  const comments = project.clientComments.filter((c) => c.role === "client");
  const shownComments = showAllComments ? comments : comments.slice(0, 2);

  return (
    <section
      id="client-review"
      aria-labelledby="client-review-heading"
      className={cn(
        "scroll-mt-24 rounded-[var(--radius-panel)] border bg-surface p-4 sm:p-5",
        needsAttention ? "border-unclear/60" : "border-rule"
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="client-review-heading" className="text-[17px] font-semibold text-ink">
              Client review
            </h2>
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[14px] font-semibold", status.tone)}>
              <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
              {status.label}
            </span>
          </div>
          <p className="mt-1 text-[14px] text-graphite" aria-live="polite">
            {review?.clientUpdatedAt
              ? `${reviewer} last responded ${timeAgo(review.clientUpdatedAt)}.`
              : "No answers yet. They appear here on their own."}
            {review?.syncedAt && ` Checked ${timeAgo(review.syncedAt)}.`}
          </p>
          {error && <p className="mt-1 text-[14px] font-medium text-missing">{error}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {canAlert && (
            <Button variant="quiet" size="sm" onClick={onEnableAlerts}>
              <Bell className="h-4 w-4" aria-hidden="true" />
              Alert me on this device
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={onCheck} disabled={checking}>
            <RefreshCw className={cn("h-4 w-4", checking && "animate-spin")} aria-hidden="true" />
            {checking ? "Checking" : "Check now"}
          </Button>
        </div>
      </div>

      {pickIds.length > 0 && (
        <p className="mt-2 text-[14px] text-ink">
          The client answered {pickIds.length === 1 ? "1 question" : `${pickIds.length} questions`} differently from
          you.{" "}
          <button
            type="button"
            onClick={() => onOpenQuestions(pickIds)}
            className="font-semibold text-action hover:underline"
          >
            Choose which answer to keep
          </button>
        </p>
      )}

      {needsAttention && (
        <div className="fade-in mt-4 rounded-[var(--radius-control)] border border-unclear/40 bg-unclear-wash/40 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <BellRing className="h-4 w-4 text-unclear" aria-hidden="true" />
              {reviewer} asked for {requests.length > 0 ? `${requests.length} change${requests.length === 1 ? "" : "s"}` : "changes"}
            </p>
            <Button variant="quiet" size="sm" onClick={onMarkAllHandled}>
              <Check className="h-4 w-4" aria-hidden="true" />
              Mark all handled
            </Button>
          </div>
          {requests.length > 0 && (
            <ul className="mt-2 divide-y divide-rule/70">
              {requests.map((r) => (
                <li key={r.requirementId} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenRequirement(r.requirementId)}
                      className="text-left text-[15px] font-semibold text-action hover:underline"
                    >
                      {r.title}
                    </button>
                    <p className="font-serif-display mt-0.5 text-[16px] leading-snug text-ink">
                      {r.note ? `“${r.note}”` : <span className="font-sans text-[14px] text-graphite">No note. Ask what they want changed.</span>}
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" className="shrink-0" onClick={() => onMarkHandled(r.requirementId)}>
                    Mark handled
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {overallOpen && requests.length === 0 && (
            <p className="mt-1 text-[14px] text-graphite">
              They didn&apos;t point at a specific requirement. Read their comment below, then mark it handled.
            </p>
          )}
          <p className="mt-2 text-[14px] text-graphite">
            When you&apos;ve made the changes, share the review link again so the client can check them.
          </p>
        </div>
      )}

      {comments.length > 0 && (
        <div className="mt-4">
          <h3 className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <MessageSquare className="h-4 w-4 text-graphite" aria-hidden="true" />
            Comments from the client
          </h3>
          <ul className="mt-2 space-y-2">
            {shownComments.map((c) => (
              <li key={c.id} className="border-l-2 border-rule-strong pl-3">
                <p className="font-serif-display text-[16px] leading-snug text-ink">{c.comment}</p>
                <p className="mt-0.5 text-[14px] text-graphite">
                  {c.author}, {timeAgo(c.createdAt)}
                </p>
              </li>
            ))}
          </ul>
          {comments.length > 2 && (
            <button
              type="button"
              onClick={() => setShowAllComments((s) => !s)}
              className="mt-2 text-[14px] font-semibold text-action hover:underline"
            >
              {showAllComments ? "Show fewer" : `Show all ${comments.length} comments`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export interface ClientAlertData {
  key: number;
  projectId: string;
  projectName: string;
  reviewer: string;
  requests: ClientChangeRequest[];
  overall: boolean;
  comment?: string;
}

/** Pops up when the client asks for changes. Stays until dismissed: this is not a passing toast. */
export function ClientChangeAlert({
  alert,
  showProjectName,
  onReview,
  onDismiss,
}: {
  alert: ClientAlertData;
  showProjectName: boolean;
  onReview: () => void;
  onDismiss: () => void;
}) {
  const shown = alert.requests.slice(0, 3);
  return (
    <div
      key={alert.key}
      role="alert"
      className="toast-in fixed top-[68px] right-3 z-50 w-[min(380px,calc(100vw-1.5rem))] rounded-[var(--radius-panel)] border border-unclear/50 bg-surface p-4 shadow-overlay sm:right-5"
    >
      <div className="flex items-start gap-3">
        <span className="voice-pulse mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-unclear-wash text-unclear">
          <BellRing className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-ink">{alert.reviewer} requested changes</p>
          {showProjectName && <p className="text-[14px] text-graphite">{alert.projectName}</p>}
          {shown.length > 0 ? (
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {shown.map((r) => (
                <li key={r.requirementId}>
                  <span className="font-semibold text-ink">{r.title}</span>
                  {r.note && <span className="text-graphite">: {r.note}</span>}
                </li>
              ))}
              {alert.requests.length > shown.length && (
                <li className="text-graphite">and {alert.requests.length - shown.length} more</li>
              )}
            </ul>
          ) : (
            <p className="mt-1 line-clamp-3 text-[14px] text-graphite">
              {alert.comment ? `“${alert.comment}”` : "They asked for changes to the brief."}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={onReview}>
              Review changes
            </Button>
            <Button size="sm" variant="quiet" onClick={onDismiss}>
              Later
            </Button>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="-mt-1 -mr-1 rounded-[var(--radius-control)] p-1.5 text-graphite hover:bg-sunk hover:text-ink"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
