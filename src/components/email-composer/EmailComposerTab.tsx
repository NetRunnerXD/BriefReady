"use client";

import { useEffect, useState } from "react";
import {
  Mail,
  Copy,
  Save,
  Send,
  RefreshCw,
  Minimize2,
  Maximize2,
  ShieldAlert,
  X,
  Loader2,
} from "lucide-react";
import {
  AnalysisResult,
  EditableProjectBrief,
  EmailDraft,
  EmailTemplateType,
  SentEmailRecord,
} from "@/types/analysis";
import {
  generateGroundedEmailDraft,
  validateEmailList,
} from "@/lib/email/generator";
import { copyToClipboard } from "@/lib/utils/export";

interface EmailComposerTabProps {
  analysis: AnalysisResult;
  brief: EditableProjectBrief;
  onFeedback: (type: "success" | "error", message: string) => void;
}

const TEMPLATE_LABELS: Record<EmailTemplateType, string> = {
  clarification_request: "1. Clarification Request",
  follow_up_reminder: "2. Follow-Up Reminder",
  confirmed_scope: "3. Confirmed Project Scope",
  project_summary: "4. Project Summary",
  scope_approval: "5. Scope Approval Request",
  meeting_request: "6. Meeting Request",
  custom: "7. Custom Email",
};

const DRAFT_STORAGE_KEY = "briefready_email_draft_v1";

export function EmailComposerTab({
  analysis,
  brief,
  onFeedback,
}: EmailComposerTabProps) {
  const [draft, setDraft] = useState<EmailDraft>(() =>
    generateGroundedEmailDraft({
      template: "clarification_request",
      tone: "professional",
      analysis,
      brief,
    })
  );

  const [sendStatus, setSendStatus] = useState<{ available: boolean; signedIn: boolean }>({ available: false, signedIn: false });
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sendHistory, setSendHistory] = useState<SentEmailRecord[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/email/send")
      .then((r) => r.json())
      .then((d) => setSendStatus({ available: Boolean(d.available), signedIn: Boolean(d.signedIn) }))
      .catch(() => {});
  }, []);

  const regenerate = (
    template: EmailTemplateType,
    tone: EmailDraft["tone"],
    modifier: "normal" | "shorten" | "expand" = "normal"
  ) => {
    const next = generateGroundedEmailDraft({
      template,
      tone,
      analysis,
      brief,
      modifier,
    });
    setDraft((prev) => ({
      ...next,
      recipient: prev.recipient,
      cc: prev.cc,
      bcc: prev.bcc,
    }));
  };

  const handleSaveDraft = () => {
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
      onFeedback("success", "Email draft saved locally.");
    } catch {
      onFeedback("error", "Could not save draft to browser storage.");
    }
  };

  const handleCopyEmail = async () => {
    const full = `To: ${draft.recipient}\n${
      draft.cc ? `CC: ${draft.cc}\n` : ""
    }${draft.bcc ? `BCC: ${draft.bcc}\n` : ""}Subject: ${draft.subject}\n\n${
      draft.body
    }`;
    const res = await copyToClipboard(full);
    if (res.ok) {
      onFeedback("success", "Email copied to clipboard.");
    } else {
      onFeedback("error", res.error ?? "Failed to copy email.");
    }
  };

  const handleOpenSendConfirm = () => {
    setValidationError(null);
    const toCheck = validateEmailList(draft.recipient);
    if (!toCheck.valid || toCheck.emails.length === 0) {
      setValidationError(
        toCheck.invalidEmail
          ? `Invalid recipient email: ${toCheck.invalidEmail}`
          : "Please enter at least one valid recipient email address."
      );
      return;
    }
    const ccCheck = validateEmailList(draft.cc);
    if (!ccCheck.valid) {
      setValidationError(`Invalid CC email: ${ccCheck.invalidEmail}`);
      return;
    }
    const bccCheck = validateEmailList(draft.bcc);
    if (!bccCheck.valid) {
      setValidationError(`Invalid BCC email: ${bccCheck.invalidEmail}`);
      return;
    }
    if (!draft.subject.trim() || !draft.body.trim()) {
      setValidationError("Subject and email body cannot be empty.");
      return;
    }
    setShowConfirmModal(true);
  };

  const handleConfirmSend = async () => {
    if (isSending) return;
    setIsSending(true);
    const idempotencyKey = crypto.randomUUID();

    try {
      const res = await fetch("/api/email/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: draft.recipient,
          cc: draft.cc,
          bcc: draft.bcc,
          subject: draft.subject,
          body: draft.body,
          confirmedByUser: true,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data?.error ?? "The email didn't go out. Try again.";
        setSendHistory((prev) => [
          {
            id: idempotencyKey,
            recipient: draft.recipient,
            cc: draft.cc,
            bcc: draft.bcc,
            subject: draft.subject,
            body: draft.body,
            template: draft.template,
            sentAt: new Date().toISOString(),
            status: "failed",
            error: msg,
          },
          ...prev,
        ]);
        onFeedback("error", msg);
        setShowConfirmModal(false);
        return;
      }

      setSendHistory((prev) => [
        {
          id: idempotencyKey,
          gmailMessageId: data.messageId,
          recipient: draft.recipient,
          cc: draft.cc,
          bcc: draft.bcc,
          subject: draft.subject,
          body: draft.body,
          template: draft.template,
          sentAt: data.sentAt,
          status: "sent",
        },
        ...prev,
      ]);
      setShowConfirmModal(false);
      onFeedback("success", `Email sent to ${draft.recipient.trim()}. Replies come to your inbox.`);
    } catch {
      onFeedback("error", "Network error while sending email.");
    } finally {
      setIsSending(false);
    }
  };

  // Sending needs an account: replies go to the sender's own email.
  const needsAccount = sendStatus.available && !sendStatus.signedIn;
  const canSend = sendStatus.available && sendStatus.signedIn;

  return (
    <div className="space-y-4">
      {/* Sending bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-surface p-4">
        <div className="flex items-center gap-2.5">
          <Mail className="h-4 w-4 text-action" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Email the client
            </h3>
            <p className="text-[13px] text-graphite">
              {needsAccount
                ? "Create an account to send from here. You can still copy the email and send it from your own mail app."
                : canSend
                ? "Sends under your name from BriefReady's address. Replies come to your inbox."
                : "Drafts are grounded in confirmed project context. Copy the email to send it from your own mail app."}
            </p>
          </div>
        </div>

        {needsAccount && (
          <div className="flex items-center gap-2">
            <a
              href={`/signup?next=${encodeURIComponent("/workspace")}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-action bg-action-soft px-3 py-1.5 text-[13px] font-semibold text-action hover:bg-action-soft"
            >
              Create account
            </a>
            <a
              href={`/signin?next=${encodeURIComponent("/workspace")}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink hover:bg-sunk"
            >
              Sign in
            </a>
          </div>
        )}
      </div>

      {/* Template & Tone Controls */}
      <div className="rounded-xl border border-rule bg-surface p-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-[13px] font-semibold text-graphite">
              Template
            </label>
            <select
              value={draft.template}
              onChange={(e) =>
                regenerate(e.target.value as EmailTemplateType, draft.tone)
              }
              className="mt-1 w-full rounded-lg border border-rule bg-sunk px-3 py-2 text-[13px] font-medium text-ink"
            >
              {Object.entries(TEMPLATE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[13px] font-semibold text-graphite">
              Tone
            </label>
            <select
              value={draft.tone}
              onChange={(e) =>
                regenerate(
                  draft.template,
                  e.target.value as EmailDraft["tone"]
                )
              }
              className="mt-1 w-full rounded-lg border border-rule bg-sunk px-3 py-2 text-[13px] font-medium text-ink"
            >
              <option value="professional">Professional</option>
              <option value="friendly">Friendly</option>
              <option value="concise">Concise</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => regenerate(draft.template, draft.tone, "shorten")}
            className="inline-flex items-center gap-1 rounded-lg border border-rule bg-surface px-2.5 py-1.5 text-[13px] font-medium text-graphite hover:bg-sunk"
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            Shorten
          </button>
          <button
            type="button"
            onClick={() => regenerate(draft.template, draft.tone, "expand")}
            className="inline-flex items-center gap-1 rounded-lg border border-rule bg-surface px-2.5 py-1.5 text-[13px] font-medium text-graphite hover:bg-sunk"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            Expand
          </button>
          <button
            type="button"
            onClick={() => regenerate(draft.template, draft.tone, "normal")}
            className="inline-flex items-center gap-1 rounded-lg border border-rule bg-surface px-2.5 py-1.5 text-[13px] font-medium text-graphite hover:bg-sunk"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Regenerate
          </button>
        </div>
      </div>

      {/* Email Editor */}
      <div className="space-y-3 rounded-xl border border-rule bg-surface p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-[13px] font-semibold text-graphite">
              Recipient (To)
            </label>
            <input
              type="email"
              value={draft.recipient}
              onChange={(e) => {
                setDraft({ ...draft, recipient: e.target.value });
                setValidationError(null);
              }}
              placeholder="client@example.com"
              className="mt-1 w-full rounded-lg border border-rule px-3 py-1.5 text-[13px]"
            />
          </div>
          <div>
            <label className="block text-[13px] font-semibold text-graphite">
              CC
            </label>
            <input
              type="text"
              value={draft.cc}
              onChange={(e) => setDraft({ ...draft, cc: e.target.value })}
              placeholder="optional@example.com"
              className="mt-1 w-full rounded-lg border border-rule px-3 py-1.5 text-[13px]"
            />
          </div>
          <div>
            <label className="block text-[13px] font-semibold text-graphite">
              BCC
            </label>
            <input
              type="text"
              value={draft.bcc}
              onChange={(e) => setDraft({ ...draft, bcc: e.target.value })}
              placeholder="optional@example.com"
              className="mt-1 w-full rounded-lg border border-rule px-3 py-1.5 text-[13px]"
            />
          </div>
        </div>

        <div>
          <label className="block text-[13px] font-semibold text-graphite">
            Subject
          </label>
          <input
            type="text"
            value={draft.subject}
            onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
            className="mt-1 w-full rounded-lg border border-rule px-3 py-2 text-[13px] font-medium"
          />
        </div>

        <div>
          <label className="block text-[13px] font-semibold text-graphite">
            Message
          </label>
          <textarea
            rows={10}
            value={draft.body}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            className="mt-1 w-full rounded-lg border border-rule bg-sunk/50 p-3 text-[13px] leading-relaxed text-ink focus:border-action focus:bg-surface focus:outline-none"
          />
        </div>

        {validationError && (
          <p className="text-[13px] font-medium text-missing">{validationError}</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyEmail}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-sunk px-3 py-1.5 text-[13px] font-semibold text-graphite hover:bg-sunk"
            >
              <Copy className="h-3.5 w-3.5 text-action" aria-hidden="true" />
              Copy email
            </button>
            <button
              type="button"
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-surface px-3 py-1.5 text-[13px] font-medium text-graphite hover:bg-sunk"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              Save draft
            </button>
          </div>

          {canSend && (
            <button
              type="button"
              onClick={handleOpenSendConfirm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-action px-4 py-2 text-[13px] font-semibold text-action-ink hover:bg-action-hover"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Review &amp; send
            </button>
          )}
        </div>
      </div>

      {/* Communication History */}
      {sendHistory.length > 0 && (
        <div className="space-y-2 rounded-xl border border-rule bg-surface p-4">
          <h4 className="text-[13px] font-bold text-graphite">
            Communication History ({sendHistory.length})
          </h4>
          {sendHistory.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border border-rule bg-sunk p-3 text-[13px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">
                  To: {item.recipient} — {item.subject}
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-[13px] font-semibold ${
                    item.status === "sent"
                      ? "bg-confirmed-wash text-confirmed"
                      : "bg-missing-wash text-missing"
                  }`}
                >
                  {item.status.toUpperCase()}
                </span>
              </div>
              <p className="mt-1 text-[13px] text-graphite">
                {new Date(item.sentAt).toLocaleString()}
                {item.error ? ` • Error: ${item.error}` : ""}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Mandatory Send Confirmation Modal */}
      {showConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-send-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-rule bg-surface p-5 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-unclear" aria-hidden="true" />
                <h4
                  id="confirm-send-title"
                  className="text-sm font-bold text-ink"
                >
                  Check the email before sending
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="rounded p-1 text-graphite hover:bg-sunk"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-3 space-y-2 rounded-lg border border-rule bg-sunk p-3 text-[13px] text-ink">
              <p>
                <strong>To:</strong> {draft.recipient}
              </p>
              {draft.cc && (
                <p>
                  <strong>CC:</strong> {draft.cc}
                </p>
              )}
              {draft.bcc && (
                <p>
                  <strong>BCC:</strong> {draft.bcc}
                </p>
              )}
              <p>
                <strong>Subject:</strong> {draft.subject}
              </p>
              <div className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap border-t border-rule pt-2 font-mono text-[13px]">
                {draft.body}
              </div>
            </div>



            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="rounded-lg border border-rule bg-surface px-3.5 py-2 text-[13px] font-medium text-graphite hover:bg-sunk"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSending || !canSend}
                onClick={handleConfirmSend}
                className="inline-flex items-center gap-1.5 rounded-lg bg-action px-4 py-2 text-[13px] font-semibold text-action-ink hover:bg-action-hover disabled:bg-rule-strong"
              >
                {isSending ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    Confirm and send
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
