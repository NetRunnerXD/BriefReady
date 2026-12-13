import { z } from "zod";

/**
 * The agent's records. Everything here is stored in MongoDB (agent_runs, agent_events,
 * approvals, agent_policies) and validated with these schemas at the API boundary.
 */

/** How much the agent may do on its own. Only L0 and L1 are enabled in the MVP. */
export const AutonomyLevelSchema = z.enum(["L0", "L1", "L2", "L3"]);
export type AutonomyLevel = z.infer<typeof AutonomyLevelSchema>;
export const ENABLED_LEVELS: readonly AutonomyLevel[] = ["L0", "L1", "L2", "L3"];

/** Where the run is in the clarification loop. Decided by the state machine, never by a model. */
export const AgentStateSchema = z.enum([
  "received",
  "triaged",
  "analyzed",
  "questions_drafted",
  "waiting_on_client",
  "reply_ingested",
  "brief_updated",
  "signoff_drafted",
  "ready_for_signoff",
  "outputs_built",
  "done",
  "failed",
  "cancelled",
]);
export type AgentState = z.infer<typeof AgentStateSchema>;

/**
 * What the run is doing right now. A run is only picked up by the job queue when it is
 * `active` or `waiting_on_client`; every other status waits for a person.
 */
export const AgentRunStatusSchema = z.enum([
  "active",
  "awaiting_approval",
  "waiting_on_client",
  "paused",
  "completed",
  "failed",
  "cancelled",
]);
export type AgentRunStatus = z.infer<typeof AgentRunStatusSchema>;

export const TERMINAL_STATUSES: readonly AgentRunStatus[] = ["completed", "failed", "cancelled"];

export const RunBudgetSchema = z.object({
  steps: z.number().int().min(0),
  polls: z.number().int().min(0),
  modelCalls: z.number().int().min(0),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  costUsd: z.number().min(0),
  latencyMs: z.number().int().min(0),
});
export type RunBudget = z.infer<typeof RunBudgetSchema>;

export const RunFactsSchema = z.object({
  /** Question rounds sent so far (0 before the first send). */
  round: z.number().int().min(0),
  /** Questions the client has been sent, across rounds. */
  askedQuestionIds: z.array(z.string()),
  /** What the last send was for, so a nudge can say the right thing. */
  lastSendPurpose: z.enum(["questions", "signoff", "nudge"]).optional(),
  /** The client's last submission seen by the reply watcher. */
  lastClientUpdatedAt: z.string().optional(),
  /** When the run started waiting on the client this round. */
  waitingSince: z.string().optional(),
  lastPolledAt: z.string().optional(),
  /** Consecutive polls that found nothing new; drives the backoff. */
  idlePolls: z.number().int().min(0),
  nudgedThisRound: z.boolean(),
  pendingApprovalId: z.string().optional(),
  pauseReason: z.string().optional(),
  /** Loop detection: the last step's key and how many times it repeated without progress. */
  lastStepKey: z.string().optional(),
  repeatCount: z.number().int().min(0),
  /** Circuit breaker on the model: consecutive transient failures. */
  modelFailures: z.number().int().min(0),
});
export type RunFacts = z.infer<typeof RunFactsSchema>;

export interface AgentRun {
  id: string;
  userId: string;
  projectId: string;
  /** Who the agent works for: the name signs emails, the address is the reply-to. */
  owner: { name: string; email?: string };
  state: AgentState;
  status: AgentRunStatus;
  level: AutonomyLevel;
  /** True until the run ends. One open run per project (unique partial index). */
  open: boolean;
  createdAt: string;
  updatedAt: string;
  /** When the queue should pick it up next. Null while a person has to act. */
  nextRunAt: string | null;
  leaseOwner: string | null;
  leaseUntil: string | null;
  /** Optimistic concurrency for run updates. */
  version: number;
  /** Last event sequence number written for this run. */
  eventSeq: number;
  facts: RunFacts;
  budget: RunBudget;
  outcome?: string;
  error?: string;
}

export const EventActorSchema = z.enum(["agent", "user", "client", "system"]);
export type EventActor = z.infer<typeof EventActorSchema>;

export type AgentEventType =
  | "run_started"
  | "triage"
  | "analysis"
  | "approval_requested"
  | "approval_decided"
  | "suggestion"
  | "share_published"
  | "sent"
  | "send_dry_run"
  | "client_activity"
  | "updates_applied"
  | "consistency"
  | "waiting"
  | "outputs"
  | "paused"
  | "resumed"
  | "level_changed"
  | "budget_exceeded"
  | "failed"
  | "cancelled"
  | "completed";

/** One line of the activity timeline and the audit log. Append-only: never updated or deleted. */
export interface AgentEvent {
  id: string;
  runId: string;
  userId: string;
  projectId: string;
  /** Per-run sequence, from 1. */
  seq: number;
  at: string;
  type: AgentEventType;
  actor: EventActor;
  /** Plain sentence for the timeline. */
  summary: string;
  state?: AgentState;
  payload?: Record<string, unknown>;
  model?: string;
  /** SHA-256 of the prompt sent to the model, so a run can be audited without storing the text. */
  promptHash?: string;
  /** Sources the step read (ids from project sources, share tokens). */
  sourceIds?: string[];
  latencyMs?: number;
  tokens?: { input: number; output: number; estimated: boolean };
  costUsd?: number;
  approvalId?: string;
}

export const ApprovalKindSchema = z.enum(["send_email", "apply_updates"]);
export type ApprovalKind = z.infer<typeof ApprovalKindSchema>;
export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired" | "superseded";

export const SendPurposeSchema = z.enum(["questions", "signoff", "nudge"]);
export type SendPurpose = z.infer<typeof SendPurposeSchema>;

/** The placeholder the review link replaces in a drafted email. */
export const REVIEW_LINK_PLACEHOLDER = "{{review_link}}";

export interface SendEmailDraft {
  purpose: SendPurpose;
  recipient: string;
  subject: string;
  body: string;
  /** Questions the email asks about, by id (all are on the review link). */
  questionIds: string[];
  /** New questions the round adds to the project when approved (e.g. from a contradiction). */
  newQuestions: Array<{ id: string; question: string; whyItMatters: string; relatedRequirementIds: string[] }>;
  /** Requirements changed at the client's request that this email tells them about. */
  announcedRequirementIds?: string[];
}

export interface UpdateItem {
  id: string;
  /** "answer": from an answered question (default). "change_request": the client asked to change a requirement. */
  kind?: "answer" | "change_request";
  questionId: string;
  question: string;
  targetRequirementId?: string;
  targetTitle: string;
  before: string | null;
  after: string;
  /** Verbatim client text backing the change. Always an exact slice of the source below. */
  quote: string;
  sourceId: string;
  sourceLabel: string;
  start: number;
  end: number;
  answeredBy: string;
}

export interface ApplyUpdatesDraft {
  items: UpdateItem[];
  /** Answers that were recorded but not turned into updates (vague, or no quote), left open for the owner. */
  leftOpen: Array<{ questionId: string; question: string; answer: string; reason: string }>;
}

export interface Approval {
  id: string;
  runId: string;
  userId: string;
  projectId: string;
  kind: ApprovalKind;
  status: ApprovalStatus;
  createdAt: string;
  expiresAt: string;
  /** One-line headline for the inbox. */
  title: string;
  /** Second line: what the owner should know before approving. */
  detail: string;
  draft: SendEmailDraft | ApplyUpdatesDraft;
  /** Used for the external side effect, so a retry never sends twice. */
  idempotencyKey: string;
  decidedAt?: string;
  decidedBy?: string;
  editedBy?: string;
  note?: string;
  result?: Record<string, unknown>;
}

export const SendHoursSchema = z.object({
  /** Hour of day, 0–23, in `timeZone`. Sends are allowed from start (inclusive) to end (exclusive). */
  start: z.number().int().min(0).max(23),
  end: z.number().int().min(1).max(24),
  timeZone: z.string().min(1).max(64),
});

export const EMAIL_TONES = ["friendly", "formal", "brief"] as const;
export const EmailToneSchema = z.enum(EMAIL_TONES);
export type EmailTone = z.infer<typeof EmailToneSchema>;

export const AgentPolicySchema = z.object({
  level: AutonomyLevelSchema,
  /** Addresses the owner entered or that were seen on the thread. */
  allowedRecipients: z.array(z.string().email().max(254)).max(50),
  allowedDomains: z.array(z.string().min(3).max(253)).max(20),
  sendHours: SendHoursSchema.nullable(),
  dailySendCap: z.number().int().min(0).max(20),
  /** Days without a client reply before a nudge is drafted. */
  nudgeAfterDays: z.number().int().min(1).max(30),
  /** Hours an approval stays open before it expires. */
  approvalTtlHours: z.number().int().min(1).max(24 * 30),
  /** How the agent's emails sound. */
  tone: EmailToneSchema.default("friendly"),
  /** Replaces the default "Thanks, <name>" at the end of every email. */
  signature: z.string().max(500).default(""),
  /** Questions listed in the email body; the rest are on the review page. */
  maxQuestionsPerEmail: z.number().int().min(1).max(20).default(8),
  /** Rounds of questions before the agent stops and asks you. The server limit still applies. */
  maxRounds: z.number().int().min(1).max(10).default(4),
  /** Draft a reminder when the client goes quiet for `nudgeAfterDays`. */
  remindClient: z.boolean().default(true),
  /**
   * Full autonomy (manual override): at any level except L0 the agent sends every email,
   * including the first and the sign-off request, and applies brief updates on its own, so a
   * run can finish with no one approving. Every send rule still applies; a blocked send waits for the owner.
   */
  fullAutonomy: z.boolean().default(false),
});
export type AgentPolicyRules = z.infer<typeof AgentPolicySchema>;

export interface AgentPolicy extends AgentPolicyRules {
  userId: string;
  projectId: string;
  updatedAt: string;
}

/** Owner input when deciding an approval. Edits apply to the draft before it executes. */
export const DecideApprovalSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().max(1000).optional(),
  edits: z
    .object({
      recipient: z.string().trim().max(254).optional(),
      subject: z.string().max(300).optional(),
      body: z.string().max(20000).optional(),
      /** For apply_updates: the items to apply. Others are rejected. */
      itemIds: z.array(z.string().max(100)).max(200).optional(),
    })
    .optional(),
});
export type DecideApprovalInput = z.infer<typeof DecideApprovalSchema>;

export const StartRunSchema = z.object({
  projectId: z.string().regex(/^[\w-]{1,100}$/),
  level: AutonomyLevelSchema.optional(),
});

export const RunCommandSchema = z.object({
  action: z.enum(["pause", "resume", "cancel", "set_level"]),
  level: AutonomyLevelSchema.optional(),
});
