import {
  ENABLED_LEVELS,
  type AgentPolicy,
  type AgentPolicyRules,
  type ApprovalKind,
  type AutonomyLevel,
  type SendEmailDraft,
  type UpdateItem,
  REVIEW_LINK_PLACEHOLDER,
} from "@/types/agent";
import type { ProjectSource } from "@/types/analysis";
import { verifyEvidenceRef } from "@/lib/analysis/sources";

/**
 * What the agent may do on its own:
 *  - L0 (observe): the agent drafts and suggests, but nothing is queued for approval.
 *  - L1 (approve each): every outward or brief-changing step waits for the owner's approval.
 *  - L2 (routine steps): reminder emails go out on their own.
 *  - L3 (full loop): question emails after the first also go out on their own.
 * Some lines hold at every level: the first email of a run, the sign-off request and changes
 * to the brief always wait for the owner. Automatic sends still pass every send rule
 * (recipient list, daily limit, working hours); if one fails, the approval waits instead.
 */
export const DEFAULT_POLICY: AgentPolicyRules = {
  level: "L1",
  allowedRecipients: [],
  allowedDomains: [],
  sendHours: null,
  dailySendCap: 3,
  nudgeAfterDays: 3,
  approvalTtlHours: 72,
  tone: "friendly",
  signature: "",
  maxQuestionsPerEmail: 8,
  maxRounds: 4,
  remindClient: true,
};

export type Decision = "suggest" | "approval" | "auto" | "refuse";

export interface DecideContext {
  /** What a send_email is for. */
  purpose?: SendEmailDraft["purpose"];
  /** True when the run hasn't emailed the client yet. */
  firstContact?: boolean;
}

export function isLevelEnabled(level: AutonomyLevel): boolean {
  return ENABLED_LEVELS.includes(level);
}

/** How a proposed action is handled at a level. Nothing at L0 or L1 runs without a person. */
export function decide(kind: ApprovalKind, level: AutonomyLevel, ctx: DecideContext = {}): Decision {
  if (!isLevelEnabled(level)) return "refuse";
  if (level === "L0") return "suggest";
  // Brief changes, sign-off requests and the first email always wait for the owner.
  if (kind !== "send_email" || level === "L1" || ctx.firstContact || ctx.purpose === "signoff") return "approval";
  if (ctx.purpose === "nudge") return "auto"; // L2 and L3
  if (ctx.purpose === "questions" && level === "L3") return "auto";
  return "approval";
}

export function resolvePolicy(stored: AgentPolicy | null | undefined): AgentPolicyRules {
  if (!stored) return { ...DEFAULT_POLICY };
  const { level, allowedRecipients, allowedDomains, sendHours, dailySendCap, nudgeAfterDays, approvalTtlHours } = stored;
  const d = DEFAULT_POLICY;
  // Policies saved before the email and round settings existed get the defaults.
  return {
    level: isLevelEnabled(level) ? level : d.level,
    allowedRecipients,
    allowedDomains,
    sendHours,
    dailySendCap,
    nudgeAfterDays,
    approvalTtlHours,
    tone: stored.tone ?? d.tone,
    signature: stored.signature ?? d.signature,
    maxQuestionsPerEmail: stored.maxQuestionsPerEmail ?? d.maxQuestionsPerEmail,
    maxRounds: stored.maxRounds ?? d.maxRounds,
    remindClient: stored.remindClient ?? d.remindClient,
  };
}

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && EMAIL.test(value.trim());
}

/**
 * A recipient is allowed when the owner listed it, its domain is listed, or the owner typed
 * it into this approval themselves (`enteredByOwner`).
 */
export function isRecipientAllowed(
  recipient: string,
  rules: Pick<AgentPolicyRules, "allowedRecipients" | "allowedDomains">,
  { enteredByOwner = false }: { enteredByOwner?: boolean } = {}
): boolean {
  if (!isValidEmail(recipient)) return false;
  if (enteredByOwner) return true;
  const addr = normalizeEmail(recipient);
  if (rules.allowedRecipients.some((r) => normalizeEmail(r) === addr)) return true;
  const domain = addr.split("@")[1] ?? "";
  return rules.allowedDomains.some((d) => {
    const want = d.trim().toLowerCase().replace(/^@/, "");
    return domain === want;
  });
}

/** True when `now` falls inside the owner's send hours (or no hours are set). */
export function withinSendHours(rules: Pick<AgentPolicyRules, "sendHours">, now: Date): boolean {
  const hours = rules.sendHours;
  if (!hours) return true;
  let hour: number;
  try {
    hour = Number(
      new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: hours.timeZone }).format(now)
    );
  } catch {
    return false;
  }
  return hours.start < hours.end ? hour >= hours.start && hour < hours.end : hour >= hours.start || hour < hours.end;
}

export type SendCheck = { ok: true } | { ok: false; reason: string };

/** Checks a send right before it happens. Every check runs again on retry. */
export function checkSend(
  draft: SendEmailDraft,
  rules: AgentPolicyRules,
  { now, sentToday, enteredByOwner }: { now: Date; sentToday: number; enteredByOwner: boolean }
): SendCheck {
  if (!draft.recipient.trim()) return { ok: false, reason: "Add the client's email address before sending." };
  if (!isRecipientAllowed(draft.recipient, rules, { enteredByOwner })) {
    return { ok: false, reason: "That address isn't on this project's recipient list." };
  }
  if (!draft.subject.trim() || !draft.body.trim()) return { ok: false, reason: "The email needs a subject and a body." };
  if (/[\r\n]/.test(draft.subject)) return { ok: false, reason: "The subject can't contain line breaks." };
  if (!draft.body.includes(REVIEW_LINK_PLACEHOLDER) && draft.purpose !== "nudge") {
    return { ok: false, reason: `Keep ${REVIEW_LINK_PLACEHOLDER} in the body so the client gets the review link.` };
  }
  if (sentToday >= rules.dailySendCap) return { ok: false, reason: `The daily limit of ${rules.dailySendCap} emails is reached.` };
  if (!withinSendHours(rules, now)) return { ok: false, reason: "It's outside this project's send hours." };
  return { ok: true };
}

/**
 * Update items may only quote text that is stored, verbatim, in a project source. Items that
 * fail are dropped before an approval is created and again before applying.
 */
export function verifiedUpdateItems(items: UpdateItem[], sources: ProjectSource[]): UpdateItem[] {
  return items.filter((item) =>
    verifyEvidenceRef(sources, { sourceId: item.sourceId, start: item.start, end: item.end, quote: item.quote })
  );
}
