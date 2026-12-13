"use client";

import { useState } from "react";
import { Check, Mail, PenLine, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { inputClasses as inputClass } from "@/components/ui/Field";
import type { ApplyUpdatesDraft, DecideApprovalInput, SendEmailDraft } from "@/types/agent";
import type { PublicApproval } from "./useAgent";

function isSend(a: PublicApproval): a is PublicApproval & { draft: SendEmailDraft } {
  return a.kind === "send_email";
}

/**
 * Steps waiting for the owner. Nothing here goes out or changes the brief until the owner
 * presses Approve; the email can be edited first and updates can be picked one by one.
 */
export function ApprovalInbox({
  approvals,
  busy,
  sendMode,
  onDecide,
}: {
  approvals: PublicApproval[];
  busy: string | null;
  sendMode: "live" | "dry_run";
  onDecide: (id: string, decision: DecideApprovalInput) => Promise<boolean>;
}) {
  if (approvals.length === 0) {
    return <p className="text-[14px] text-graphite">Nothing is waiting for you.</p>;
  }
  return (
    <ul className="space-y-3">
      {approvals.map((a) => (
        <li key={a.id}>
          {isSend(a) ? (
            <SendApproval approval={a} busy={busy === `approval:${a.id}`} sendMode={sendMode} onDecide={onDecide} />
          ) : (
            <ApplyApproval
              approval={a as PublicApproval & { draft: ApplyUpdatesDraft }}
              busy={busy === `approval:${a.id}`}
              onDecide={onDecide}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function Shell({ title, detail, expiresAt, children }: { title: string; detail: string; expiresAt: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[var(--radius-panel)] border border-unclear/40 bg-surface p-4">
      <p className="text-[15px] font-semibold text-ink">{title}</p>
      <p className="mt-0.5 text-[13px] text-graphite">{detail}</p>
      <p className="mt-0.5 text-[12px] text-graphite">
        Open until {new Date(expiresAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
      </p>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function SendApproval({
  approval,
  busy,
  sendMode,
  onDecide,
}: {
  approval: PublicApproval & { draft: SendEmailDraft };
  busy: boolean;
  sendMode: "live" | "dry_run";
  onDecide: (id: string, decision: DecideApprovalInput) => Promise<boolean>;
}) {
  const d = approval.draft;
  const [editing, setEditing] = useState(!d.recipient);
  const [recipient, setRecipient] = useState(d.recipient);
  const [subject, setSubject] = useState(d.subject);
  const [body, setBody] = useState(d.body);
  const edited = recipient !== d.recipient || subject !== d.subject || body !== d.body;

  const approve = () =>
    onDecide(approval.id, {
      decision: "approve",
      edits: edited ? { recipient: recipient.trim(), subject, body } : undefined,
    });

  return (
    <Shell title={approval.title} detail={approval.detail} expiresAt={approval.expiresAt}>
      {editing ? (
        <div className="space-y-2">
          <label className="block text-[13px] font-semibold text-ink">
            To
            <input
              type="email"
              className={`${inputClass} mt-1`}
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="client@example.com"
              autoComplete="off"
            />
          </label>
          <label className="block text-[13px] font-semibold text-ink">
            Subject
            <input className={`${inputClass} mt-1`} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </label>
          <label className="block text-[13px] font-semibold text-ink">
            Message
            <textarea className={`${inputClass} mt-1 min-h-48 font-mono text-[13px]`} value={body} onChange={(e) => setBody(e.target.value)} />
          </label>
          <p className="text-[12px] text-graphite">Keep {"{{review_link}}"} in the message. It becomes the client&apos;s review link when you approve.</p>
        </div>
      ) : (
        <div className="rounded-[var(--radius-control)] border border-rule bg-sunk p-3 text-[13px]">
          <p className="text-graphite">
            To <span className="font-semibold text-ink">{recipient || "no recipient yet"}</span>
          </p>
          <p className="mt-1 font-semibold text-ink">{subject}</p>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap font-sans text-ink">{body}</pre>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={approve} disabled={busy || !recipient.trim()}>
          <Mail className="h-4 w-4" aria-hidden="true" />
          {sendMode === "live" ? `Send to ${recipient.trim() || "client"}` : "Approve (Gmail isn't connected, nothing is sent)"}
        </Button>
        {!editing && (
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)} disabled={busy}>
            <PenLine className="h-4 w-4" aria-hidden="true" />
            Edit
          </Button>
        )}
        <Button size="sm" variant="quiet" onClick={() => onDecide(approval.id, { decision: "reject" })} disabled={busy}>
          <X className="h-4 w-4" aria-hidden="true" />
          Reject
        </Button>
      </div>
    </Shell>
  );
}

function ApplyApproval({
  approval,
  busy,
  onDecide,
}: {
  approval: PublicApproval & { draft: ApplyUpdatesDraft };
  busy: boolean;
  onDecide: (id: string, decision: DecideApprovalInput) => Promise<boolean>;
}) {
  const { items, leftOpen } = approval.draft;
  const [selected, setSelected] = useState<Set<string>>(() => new Set(items.map((i) => i.id)));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Shell title={approval.title} detail={approval.detail} expiresAt={approval.expiresAt}>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="rounded-[var(--radius-control)] border border-rule bg-surface p-3">
            <label className="flex cursor-pointer gap-2.5">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[var(--action)]"
                checked={selected.has(item.id)}
                onChange={() => toggle(item.id)}
                disabled={busy}
              />
              <span className="min-w-0 text-[13px]">
                <span className="block font-semibold text-ink">{item.targetTitle}</span>
                <span className="block text-graphite">{item.question}</span>
                {item.before && (
                  <span className="mt-1 block text-graphite line-through decoration-graphite/50">{item.before}</span>
                )}
                <span className="mt-0.5 block text-ink">{item.after}</span>
                <span className="mt-1 block border-l-2 border-confirmed/60 pl-2 text-graphite">
                  &ldquo;{item.quote}&rdquo; <span className="whitespace-nowrap">from {item.sourceLabel}</span>
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {leftOpen.length > 0 && (
        <div className="mt-3 text-[13px] text-graphite">
          <p className="font-semibold text-ink">Left open for you</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {leftOpen.map((l) => (
              <li key={l.questionId}>
                {l.question} The client wrote &ldquo;{l.answer}&rdquo;. {l.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={() => onDecide(approval.id, { decision: "approve", edits: { itemIds: [...selected] } })}
          disabled={busy || selected.size === 0}
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          Apply {selected.size} of {items.length}
        </Button>
        <Button size="sm" variant="quiet" onClick={() => onDecide(approval.id, { decision: "reject" })} disabled={busy}>
          <X className="h-4 w-4" aria-hidden="true" />
          Reject all
        </Button>
      </div>
    </Shell>
  );
}
