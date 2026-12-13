"use client";

import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { draftQuestionEmail } from "@/lib/agent/tools/drafting";
import { EMAIL_TONES, REVIEW_LINK_PLACEHOLDER, type AgentPolicyRules, type EmailTone } from "@/types/agent";
import type { WorkspaceProject } from "@/types/project";

const TONE_INFO: Record<EmailTone, { name: string; detail: string }> = {
  friendly: { name: "Friendly", detail: "Warm and relaxed. Good for most clients." },
  formal: { name: "Formal", detail: "Polite and businesslike." },
  brief: { name: "Short", detail: "Just the questions and the link." },
};

const field = "h-9 w-full rounded-[var(--radius-control)] border border-rule-strong bg-surface px-2.5 text-[14px] text-ink";
const label = "text-[13px] font-semibold text-ink";
const hint = "mt-0.5 text-[12px] text-graphite";

/**
 * The owner's rules for this project's agent: who it may email, how its emails read, and when it
 * gives up or reminds. Every email waits for the owner's approval unless full autonomy is on.
 */
export function AgentSettings({
  policy,
  project,
  ownerName,
  busy,
  cannotSaveReason,
  onSave,
}: {
  /** Set when settings can't be saved yet, e.g. the project is only in this browser. */
  cannotSaveReason?: string;
  policy: AgentPolicyRules;
  project: WorkspaceProject;
  ownerName: string;
  busy: boolean;
  onSave: (policy: AgentPolicyRules) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<AgentPolicyRules>(policy);
  const [emails, setEmails] = useState(policy.allowedRecipients.join(", "));
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof AgentPolicyRules>(key: K, value: AgentPolicyRules[K]) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [key]: value }));
  };

  const recipients = emails
    .split(/[\s,;]+/)
    .map((e) => e.trim())
    .filter(Boolean);
  const badEmail = recipients.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));

  const preview = useMemo(
    () =>
      draftQuestionEmail(project, {
        round: 0,
        ownerName,
        recipient: recipients[0] ?? "",
        tone: draft.tone,
        signature: draft.signature,
        maxListed: draft.maxQuestionsPerEmail,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, ownerName, draft.tone, draft.signature, draft.maxQuestionsPerEmail, emails]
  );

  const save = async () => {
    if (badEmail) {
      setError(`"${badEmail}" doesn't look like an email address.`);
      return;
    }
    setError(null);
    // Full autonomy is switched in the agent panel and saved there; keep whatever it is now.
    const ok = await onSave({ ...draft, fullAutonomy: policy.fullAutonomy, allowedRecipients: recipients });
    setSaved(ok);
  };

  return (
    <section
      aria-labelledby="agent-settings-title"
      className="rounded-[var(--radius-panel)] border border-rule bg-surface p-4 sm:p-5"
    >
      <h2 id="agent-settings-title" className="text-[17px] font-semibold text-ink">
        How the agent works on this project
      </h2>
      <p className="mt-1 text-[14px] text-graphite">
        {policy.fullAutonomy
          ? "Full autonomy is on: the agent emails the client and updates the brief without asking you."
          : "Nothing goes to the client without your approval. These settings shape what the agent drafts."}
      </p>

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <div>
            <label htmlFor="agent-recipients" className={label}>
              Client email
            </label>
            <input
              id="agent-recipients"
              className={cn(field, "mt-1")}
              value={emails}
              placeholder="client@example.com"
              onChange={(e) => {
                setSaved(false);
                setEmails(e.target.value);
              }}
            />
            <p className={hint}>The agent only emails these addresses. Separate several with commas.</p>
          </div>

          <fieldset>
            <legend className={label}>How emails sound</legend>
            <div role="radiogroup" className="mt-1.5 grid gap-2 sm:grid-cols-3">
              {EMAIL_TONES.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={draft.tone === t}
                  onClick={() => set("tone", t)}
                  className={cn(
                    "rounded-[var(--radius-control)] border p-2.5 text-left",
                    draft.tone === t ? "border-action bg-action-soft" : "border-rule hover:bg-sunk"
                  )}
                >
                  <span className="block text-[14px] font-semibold text-ink">{TONE_INFO[t].name}</span>
                  <span className="block text-[12px] leading-snug text-graphite">{TONE_INFO[t].detail}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <div>
            <label htmlFor="agent-signature" className={label}>
              Sign-off <span className="font-normal text-graphite">(optional)</span>
            </label>
            <textarea
              id="agent-signature"
              rows={2}
              className={cn(field, "mt-1 h-auto py-2")}
              value={draft.signature}
              placeholder={`Thanks,\n${ownerName || "Your name"}`}
              onChange={(e) => set("signature", e.target.value.slice(0, 500))}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <NumberField
              id="agent-max-questions"
              label="Questions per email"
              hint="The rest wait on the review page."
              value={draft.maxQuestionsPerEmail}
              min={1}
              max={20}
              onChange={(v) => set("maxQuestionsPerEmail", v)}
            />
            <NumberField
              id="agent-rounds"
              label="Rounds of questions"
              hint="Then it stops and asks you."
              value={draft.maxRounds}
              min={1}
              max={10}
              onChange={(v) => set("maxRounds", v)}
            />
            <NumberField
              id="agent-cap"
              label="Emails a day, at most"
              value={draft.dailySendCap}
              min={0}
              max={20}
              onChange={(v) => set("dailySendCap", v)}
            />
            <NumberField
              id="agent-ttl"
              label="Approvals expire after (hours)"
              value={draft.approvalTtlHours}
              min={1}
              max={720}
              onChange={(v) => set("approvalTtlHours", v)}
            />
          </div>

          <div className="rounded-[var(--radius-control)] border border-rule p-3">
            <label className="flex items-center gap-2 text-[14px] font-semibold text-ink">
              <input
                type="checkbox"
                checked={draft.remindClient}
                onChange={(e) => set("remindClient", e.target.checked)}
              />
              Draft a reminder when the client goes quiet
            </label>
            {draft.remindClient && (
              <div className="mt-2 flex items-center gap-2 text-[14px] text-ink">
                After
                <input
                  aria-label="Days before a reminder"
                  type="number"
                  min={1}
                  max={30}
                  className={cn(field, "w-16")}
                  value={draft.nudgeAfterDays}
                  onChange={(e) => set("nudgeAfterDays", clamp(Number(e.target.value), 1, 30))}
                />
                days without a reply
              </div>
            )}
          </div>

          <div className="rounded-[var(--radius-control)] border border-rule p-3">
            <label className="flex items-center gap-2 text-[14px] font-semibold text-ink">
              <input
                type="checkbox"
                checked={Boolean(draft.sendHours)}
                onChange={(e) =>
                  set(
                    "sendHours",
                    e.target.checked
                      ? { start: 9, end: 18, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }
                      : null
                  )
                }
              />
              Only send during working hours
            </label>
            {draft.sendHours && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[14px] text-ink">
                From
                <HourSelect
                  label="Start hour"
                  value={draft.sendHours.start}
                  options={range(0, 23)}
                  onChange={(start) => set("sendHours", { ...draft.sendHours!, start })}
                />
                to
                <HourSelect
                  label="End hour"
                  value={draft.sendHours.end}
                  options={range(1, 24)}
                  onChange={(end) => set("sendHours", { ...draft.sendHours!, end })}
                />
                <span className="text-[12px] text-graphite">({draft.sendHours.timeZone})</span>
              </div>
            )}
          </div>
        </div>

        <div>
          <p className={label}>What the first email will look like</p>
          {preview ? (
            <div className="mt-1.5 rounded-[var(--radius-control)] border border-rule bg-sunk p-3 text-[13px] text-ink">
              <p className="border-b border-rule pb-2">
                <span className="text-graphite">Subject: </span>
                <span className="font-semibold">{preview.subject}</span>
              </p>
              <pre className="mt-2 font-sans whitespace-pre-wrap">
                {preview.body.split(REVIEW_LINK_PLACEHOLDER).join("[review link]")}
              </pre>
            </div>
          ) : (
            <p className="mt-1.5 text-[13px] text-graphite">No open questions right now, so there&apos;s nothing to send.</p>
          )}
          <p className={hint}>You can still edit each email before you approve it.</p>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-[13px] text-missing">
          {error}
        </p>
      )}
      <div className="mt-5 flex items-center gap-3">
        <Button onClick={save} loading={busy} disabled={busy || Boolean(cannotSaveReason)}>
          Save settings
        </Button>
        {cannotSaveReason && <span className="text-[13px] text-graphite">{cannotSaveReason}</span>}
        {saved && (
          <span className="inline-flex items-center gap-1 text-[13px] text-confirmed" role="status">
            <Check className="h-4 w-4" aria-hidden="true" />
            Saved
          </span>
        )}
      </div>
    </section>
  );
}

function clamp(n: number, min: number, max: number) {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : min;
}

function range(a: number, b: number) {
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

function HourSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: number;
  options: number[];
  onChange: (v: number) => void;
}) {
  return (
    <select aria-label={label} className={cn(field, "w-20")} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {options.map((h) => (
        <option key={h} value={h}>
          {String(h).padStart(2, "0")}:00
        </option>
      ))}
    </select>
  );
}

function NumberField({
  id,
  label: text,
  hint: help,
  value,
  min,
  max,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}
      </label>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        className={cn(field, "mt-1")}
        value={value}
        onChange={(e) => onChange(clamp(Number(e.target.value), min, max))}
      />
      {help && <p className={hint}>{help}</p>}
    </div>
  );
}
