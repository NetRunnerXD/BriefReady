import crypto from "crypto";
import {
  TERMINAL_STATUSES,
  type AgentRun,
  type AgentRunStatus,
  type AgentState,
  type ApplyUpdatesDraft,
  type Approval,
  type AutonomyLevel,
  type DecideApprovalInput,
  type RunBudget,
  type RunFacts,
  type SendEmailDraft,
  type UpdateItem,
} from "@/types/agent";
import type { WorkspaceProject } from "@/types/project";
import {
  addClarificationQuestion,
  applyProposedUpdate,
  applyWithRetry,
  recheckConsistency,
  rejectProposedUpdate,
  updateRequirement,
} from "@/lib/projects/workspace-actions";
import { createSnapshot, hydrateProjectFromAnalysis } from "@/lib/projects/store";
import { mergeClientReview } from "@/lib/projects/client-review";
import { findUnverifiedEvidence, getProjectSources, REQUEST_SOURCE_ID, verifyEvidenceRef } from "@/lib/analysis/sources";
import { drainQueue } from "@/lib/jobs/queue";
import { eventFor, promptHash, type NewEvent } from "./audit";
import {
  addModelCall,
  checkBudget,
  costOfCall,
  emptyBudget,
  getBudgetLimits,
  getModelPricing,
  isAgentEnabled,
  type BudgetLimits,
} from "./budget";
import { checkSend, decide, isLevelEnabled, isValidEmail, normalizeEmail, resolvePolicy, verifiedUpdateItems } from "./policy";
import { isEnd, isGate, phaseFor, statusFor, transition, type AgentPhase, type AgentSignal } from "./state-machine";
import type { AgentDeps } from "./ports";
import { callTool, analyzeRequest, checkConsistency, draftQuestions, generateOutputs, ingestReply } from "./tools/registry";
import { draftNudgeEmail, draftSignoffEmail, fillReviewLink } from "./tools/drafting";
import {
  appendChange,
  changeQuestionId,
  changeRequestItem,
  conflictQuestionId,
  ingestClientAnswers,
  pendingClientFeedback,
  type ClientFeedback,
} from "./tools/ingest";
import { buildOutputs } from "./tools/outputs";

/** The owner's round limit, never above the server's. */
function levelName(level: AutonomyLevel): string {
  return { L0: "observe", L1: "approve each step", L2: "routine steps", L3: "full loop" }[level];
}

function roundLimit(limits: { maxRounds: number }, policy: { maxRounds: number }): number {
  return Math.min(limits.maxRounds, policy.maxRounds);
}

const AGENT_ACTOR = "BriefReady agent";
const LEASE_MS = 2 * 60_000;
const MIN_POLL_MS = 2 * 60_000;
const MAX_POLL_MS = 30 * 60_000;
const DAY_MS = 86_400_000;
/** Fallback codes that mean "try again later", as opposed to "no key" or "switched off". */
const TRANSIENT_MODEL_CODES = new Set(["overloaded", "timeout", "network", "rate_limited", "rate-limited", "server_error"]);

/** Pause reasons, shown in plain words in the UI. */
export const PAUSE_REASONS: Record<string, string> = {
  owner_paused: "You paused the agent.",
  observe_only: "Observe mode: the agent drafted a step for you to look at and took no action.",
  owner_rejected: "You turned down the last draft. Resume to have the agent draft again.",
  approval_expired: "An approval expired before anyone answered it.",
  budget: "A budget limit was reached.",
  model_unavailable: "The AI model kept failing. Resume to try again.",
  link_missing: "The review link is gone or expired. Share the project again, then resume.",
  client_requested_changes: "The client asked for changes. Look at them, then resume.",
  too_many_rounds: "Several question rounds went by without settling the brief. Take a look, then resume.",
  level_locked: "That autonomy level isn't available yet.",
  disabled: "The agent is switched off on this server.",
};

export class AgentError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400
  ) {
    super(message);
    this.name = "AgentError";
  }
}

function addMs(iso: string, ms: number): string {
  return new Date(Date.parse(iso) + ms).toISOString();
}

function emptyFacts(): RunFacts {
  return { round: 0, askedQuestionIds: [], idlePolls: 0, nudgedThisRound: false, repeatCount: 0, modelFailures: 0 };
}

async function appendEvents(deps: AgentDeps, run: AgentRun, events: NewEvent[]) {
  const now = deps.now();
  for (const e of events) await deps.store.appendEvent(eventFor(run, e, now));
}

/** Read–modify–write on a run with its version, retried on conflict. */
async function updateRun(
  deps: AgentDeps,
  userId: string,
  runId: string,
  mutate: (run: AgentRun) => AgentRun | null
): Promise<AgentRun | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await deps.store.getRun(userId, runId);
    if (!current) return null;
    const next = mutate(current);
    if (!next) return current;
    const saved = await deps.store.saveRun({ ...next, updatedAt: deps.now() }, current.version);
    if (saved) return saved;
  }
  throw new AgentError("CONFLICT", "The agent run changed while saving. Try again.", 409);
}

function newApproval(
  deps: AgentDeps,
  run: AgentRun,
  kind: Approval["kind"],
  draft: SendEmailDraft | ApplyUpdatesDraft,
  title: string,
  detail: string,
  ttlHours: number
): Approval {
  const now = deps.now();
  const id = crypto.randomUUID();
  return {
    id,
    runId: run.id,
    userId: run.userId,
    projectId: run.projectId,
    kind,
    status: "pending",
    createdAt: now,
    expiresAt: addMs(now, ttlHours * 3_600_000),
    title,
    detail,
    draft,
    idempotencyKey: `agent-${run.id}-${id}`,
  };
}

function isSendDraft(draft: Approval["draft"]): draft is SendEmailDraft {
  return "purpose" in draft;
}

// ---------------------------------------------------------------------------------------
// Starting and controlling runs
// ---------------------------------------------------------------------------------------

export async function startRun(
  deps: AgentDeps,
  input: { userId: string; owner: AgentRun["owner"]; projectId: string; level?: AutonomyLevel }
): Promise<AgentRun> {
  if (!isAgentEnabled(deps.env)) throw new AgentError("AGENT_DISABLED", PAUSE_REASONS.disabled, 503);
  const stored = await deps.projects.get(input.userId, input.projectId);
  if (!stored) throw new AgentError("PROJECT_NOT_FOUND", "Save the project to your account first, then run the agent.", 404);

  const policy = resolvePolicy(await deps.store.getPolicy(input.userId, input.projectId));
  const level = input.level ?? policy.level;
  if (!isLevelEnabled(level)) throw new AgentError("LEVEL_LOCKED", PAUSE_REASONS.level_locked);

  const now = deps.now();
  const run: AgentRun = {
    id: crypto.randomUUID(),
    userId: input.userId,
    projectId: input.projectId,
    owner: input.owner,
    state: "received",
    status: "active",
    level,
    open: true,
    createdAt: now,
    updatedAt: now,
    nextRunAt: now,
    leaseOwner: null,
    leaseUntil: null,
    version: 1,
    eventSeq: 0,
    facts: {
      ...emptyFacts(),
      // Activity already on an existing link is not new to the agent.
      lastClientUpdatedAt: stored.project.clientReview?.clientUpdatedAt,
    },
    budget: emptyBudget(),
  };
  const created = await deps.store.createRun(run);
  if (!created.ok) throw new AgentError("RUN_EXISTS", "The agent is already working on this project.", 409);
  await appendEvents(deps, run, [
    {
      type: "run_started",
      actor: "user",
      summary: `Started the agent in ${levelName(level)} mode.`,
      payload: { level },
    },
  ]);
  return run;
}

export async function commandRun(
  deps: AgentDeps,
  input: { userId: string; runId: string; action: "pause" | "resume" | "cancel" | "set_level"; level?: AutonomyLevel }
): Promise<AgentRun> {
  const run = await deps.store.getRun(input.userId, input.runId);
  if (!run) throw new AgentError("NOT_FOUND", "Agent run not found.", 404);
  if (TERMINAL_STATUSES.includes(run.status)) throw new AgentError("RUN_ENDED", "This run has ended. Start a new one.", 409);
  const now = deps.now();

  if (input.action === "set_level") {
    const level = input.level;
    if (!level || !isLevelEnabled(level)) throw new AgentError("LEVEL_LOCKED", PAUSE_REASONS.level_locked);
    const policy = resolvePolicy(await deps.store.getPolicy(run.userId, run.projectId));
    await deps.store.putPolicy({ ...policy, level, userId: run.userId, projectId: run.projectId, updatedAt: now });
    const saved = await updateRun(deps, run.userId, run.id, (r) => ({ ...r, level }));
    await appendEvents(deps, saved!, [
      { type: "level_changed", actor: "user", summary: `Autonomy set to ${levelName(level)}.`, payload: { from: run.level, to: level } },
    ]);
    return saved!;
  }

  if (input.action === "pause") {
    const saved = await updateRun(deps, run.userId, run.id, (r) =>
      r.status === "paused" ? null : { ...r, status: "paused", nextRunAt: null, facts: { ...r.facts, pauseReason: "owner_paused" } }
    );
    await appendEvents(deps, saved!, [{ type: "paused", actor: "user", summary: "Paused by you." }]);
    return saved!;
  }

  if (input.action === "cancel") {
    const saved = await updateRun(deps, run.userId, run.id, (r) => ({
      ...r,
      state: "cancelled",
      status: "cancelled",
      open: false,
      nextRunAt: null,
      outcome: "Cancelled by the owner.",
    }));
    await supersedeApprovals(deps, run, "Run cancelled.");
    await appendEvents(deps, saved!, [{ type: "cancelled", actor: "user", summary: "Cancelled by you. Nothing else will be sent." }]);
    return saved!;
  }

  // resume
  if (!isAgentEnabled(deps.env)) throw new AgentError("AGENT_DISABLED", PAUSE_REASONS.disabled, 503);
  const pending = (await deps.store.listApprovals(run.userId, { projectId: run.projectId, status: "pending" })).filter(
    (a) => a.runId === run.id
  );
  const gating = pending.find((a) => a.id === run.facts.pendingApprovalId);
  const saved = await updateRun(deps, run.userId, run.id, (r) => {
    if (r.status !== "paused") return null;
    let state: AgentState = r.state;
    // A gate whose approval is gone goes back to the step that drafts it.
    if (isGate(state) && !gating) state = state === "questions_drafted" ? "analyzed" : "brief_updated";
    const status: AgentRunStatus = statusFor(state, { gate: Boolean(gating) });
    return {
      ...r,
      state,
      status,
      nextRunAt: status === "awaiting_approval" ? null : now,
      facts: { ...r.facts, pauseReason: undefined, repeatCount: 0, modelFailures: 0, pendingApprovalId: gating?.id },
    };
  });
  await appendEvents(deps, saved!, [{ type: "resumed", actor: "user", summary: "Resumed by you." }]);
  return saved!;
}

async function supersedeApprovals(deps: AgentDeps, run: AgentRun, note: string) {
  const pending = await deps.store.listApprovals(run.userId, { projectId: run.projectId, status: "pending" });
  for (const a of pending.filter((p) => p.runId === run.id)) {
    await deps.store.transitionApproval(a.id, "pending", { status: "superseded", note, decidedAt: deps.now() });
  }
}

// ---------------------------------------------------------------------------------------
// One step of a leased run
// ---------------------------------------------------------------------------------------

interface StepOutcome {
  /** Undefined: stay in this state and try again after `delayMs`. */
  signal?: AgentSignal;
  /** Leaves an approval open in a state that is otherwise worked by the runner. */
  gate?: boolean;
  pause?: keyof typeof PAUSE_REASONS;
  delayMs?: number;
  facts?: Partial<RunFacts>;
  budget?: RunBudget;
  events: NewEvent[];
  approval?: Approval;
  /** An approval the level lets the agent carry out itself, right after this step is saved. */
  autoApprovalId?: string;
  /** Polls are expected to repeat; they don't count toward loop detection. */
  isPoll?: boolean;
  outcome?: string;
}

interface StepContext {
  deps: AgentDeps;
  run: AgentRun;
  project: WorkspaceProject;
  limits: BudgetLimits;
  now: string;
}

/** Runs the step for the run's current state and saves the result. Call with a leased run. */
export async function runStep(deps: AgentDeps, leased: AgentRun): Promise<AgentRun | null> {
  const now = deps.now();
  const limits = getBudgetLimits(deps.env);
  const run = leased;
  const phase = phaseFor(run.state);
  if (!phase || isEnd(run.state)) {
    // Nothing to do here (gate or end state). Park it so the queue stops picking it up.
    return deps.store.saveRun({ ...run, nextRunAt: null, updatedAt: now }, run.version);
  }

  const budgetCheck = checkBudget(run, limits, { willCallModel: phase === "analyze" });
  let outcome: StepOutcome;
  if (!budgetCheck.ok) {
    outcome = {
      pause: "budget",
      events: [{ type: "budget_exceeded", actor: "system", summary: `${budgetCheck.reason} Paused.`, payload: { limit: budgetCheck.limit } }],
    };
  } else {
    const stored = await deps.projects.get(run.userId, run.projectId);
    if (!stored) {
      outcome = {
        signal: "fail",
        outcome: "The project was deleted.",
        events: [{ type: "failed", actor: "system", summary: "The project is gone, so the run stopped." }],
      };
    } else {
      try {
        outcome = await PHASES[phase]({ deps, run, project: stored.project, limits, now });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        outcome = {
          delayMs: 5 * 60_000,
          events: [{ type: "failed", actor: "system", summary: "A step failed and will be retried.", payload: { phase, error: message.slice(0, 300) } }],
        };
      }
    }
  }
  const saved = await saveStep(deps, run, outcome, now);
  if (!saved || !outcome.autoApprovalId) return saved;
  return (await autoApprove(deps, saved, outcome.autoApprovalId)) ?? saved;
}

/**
 * Carries out an approval the autonomy level allows without the owner. Every send rule still
 * applies; if one blocks it, the approval stays open for the owner with the reason.
 */
async function autoApprove(deps: AgentDeps, run: AgentRun, approvalId: string): Promise<AgentRun | null> {
  try {
    const result = await decideApproval(deps, {
      userId: run.userId,
      approvalId,
      decision: { decision: "approve" },
      actorName: "AI agent",
      auto: true,
    });
    return result.run;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    await appendEvents(deps, run, [
      { type: "approval_requested", actor: "agent", summary: `Couldn't send this on its own (${reason}) It's waiting for your approval.`, approvalId },
    ]);
    return deps.store.getRun(run.userId, run.id);
  }
}

async function saveStep(deps: AgentDeps, run: AgentRun, outcome: StepOutcome, now: string): Promise<AgentRun | null> {
  const state = outcome.signal ? transition(run.state, outcome.signal) : run.state;
  const status: AgentRunStatus = outcome.pause ? "paused" : statusFor(state, { gate: outcome.gate });
  const stepKey = `${run.state}:${outcome.signal ?? "stay"}`;
  const progressed = Boolean(outcome.signal) && state !== run.state;
  const repeatCount = outcome.isPoll || progressed ? 0 : run.facts.lastStepKey === stepKey ? run.facts.repeatCount + 1 : 0;
  const budget = outcome.budget ?? run.budget;
  const ended = TERMINAL_STATUSES.includes(status);

  const next: AgentRun = {
    ...run,
    state,
    status,
    open: !ended,
    nextRunAt: status === "active" || status === "waiting_on_client" ? addMs(now, outcome.delayMs ?? 0) : null,
    updatedAt: now,
    leaseOwner: run.leaseOwner,
    leaseUntil: run.leaseUntil,
    budget: { ...budget, steps: budget.steps + 1, polls: budget.polls + (outcome.isPoll ? 1 : 0) },
    facts: {
      ...run.facts,
      ...outcome.facts,
      lastStepKey: stepKey,
      repeatCount,
      pauseReason: outcome.pause ?? (status === "paused" ? run.facts.pauseReason : undefined),
      ...(outcome.approval ? { pendingApprovalId: outcome.approval.id } : {}),
    },
    ...(outcome.outcome ? { outcome: outcome.outcome } : {}),
  };
  const saved = await deps.store.saveRun(next, run.version);
  if (!saved) return null; // The owner paused or cancelled meanwhile; drop this step's result.
  if (outcome.approval) await deps.store.createApproval(outcome.approval);
  const events = [...outcome.events];
  if (outcome.pause) events.push({ type: "paused", actor: "agent", summary: PAUSE_REASONS[outcome.pause] ?? "Paused." });
  if (state === "done" && run.state !== "done") events.push({ type: "completed", actor: "agent", summary: "Done. The brief is signed off and the outputs are built." });
  await appendEvents(deps, saved, events.map((e) => ({ ...e, state: e.state ?? saved.state })));
  return saved;
}

const PHASES: Record<AgentPhase, (ctx: StepContext) => Promise<StepOutcome>> = {
  async triage({ project }) {
    const text = project.requestText.trim();
    if (!project.analysis && text.length < 20) {
      return {
        signal: "not_a_request",
        outcome: "There was no request to work on.",
        events: [{ type: "triage", actor: "agent", summary: "The request is empty or too short to work on.", sourceIds: [REQUEST_SOURCE_ID] }],
      };
    }
    return {
      signal: "triage_ok",
      events: [{ type: "triage", actor: "agent", summary: `Read the request (${text.length} characters).`, sourceIds: [REQUEST_SOURCE_ID] }],
    };
  },

  async analyze({ deps, run, project, limits }) {
    if (project.analysis) {
      const a = project.analysis;
      return {
        signal: "analyzed",
        events: [
          {
            type: "analysis",
            actor: "agent",
            summary: `Used the existing analysis: ${a.requirements.length} requirements, ${a.clarificationQuestions.length} questions.`,
            payload: { reused: true, unverifiedEvidence: findUnverifiedEvidence(project).length },
            sourceIds: [REQUEST_SOURCE_ID],
          },
        ],
      };
    }
    const started = Date.now();
    const call = await callTool(analyzeRequest, { requestText: project.requestText }, { project, analyze: deps.analyze, now: deps.now() });
    const latencyMs = Date.now() - started;
    const result = call.result;
    const transient = result.analysisMode === "fallback" && TRANSIENT_MODEL_CODES.has(result.fallbackCode ?? "");
    const calledModel = result.analysisMode === "ai" || Boolean(call.usage) || transient;
    const cost = costOfCall(call.usage, { prompt: call.prompt.system + call.prompt.user, output: JSON.stringify(result) }, getModelPricing(deps.env));
    const budget = calledModel ? addModelCall(run.budget, cost, latencyMs) : run.budget;
    const audit = {
      model: result.providerLabel,
      promptHash: promptHash(call.prompt.system, call.prompt.user),
      latencyMs,
      ...(calledModel ? { tokens: { input: cost.input, output: cost.output, estimated: cost.estimated }, costUsd: cost.costUsd } : {}),
      sourceIds: [REQUEST_SOURCE_ID],
    };

    if (transient) {
      const failures = run.facts.modelFailures + 1;
      if (failures >= limits.maxModelFailures) {
        return {
          pause: "model_unavailable",
          budget,
          facts: { modelFailures: failures },
          events: [{ type: "analysis", actor: "agent", summary: "The AI model was unavailable again.", payload: { fallbackCode: result.fallbackCode, priced: cost.priced }, ...audit }],
        };
      }
      return {
        budget,
        delayMs: 30_000 * 2 ** failures,
        facts: { modelFailures: failures },
        events: [{ type: "analysis", actor: "agent", summary: "The AI model was busy; trying again shortly.", payload: { fallbackCode: result.fallbackCode, priced: cost.priced }, ...audit }],
      };
    }

    const saved = await applyWithRetry(deps.projects, run.userId, run.projectId, (p) =>
      p.analysis ? null : hydrateProjectFromAnalysis(p, result, AGENT_ACTOR)
    );
    if (!saved.ok) throw new Error(`Couldn't save the analysis (${saved.reason}).`);
    const unverified = findUnverifiedEvidence(saved.project).length;
    return {
      signal: "analyzed",
      budget,
      facts: { modelFailures: 0 },
      events: [
        {
          type: "analysis",
          actor: "agent",
          summary:
            result.analysisMode === "ai"
              ? `Analyzed the request: ${result.requirements.length} requirements, ${result.clarificationQuestions.length} questions.`
              : `Analyzed the request offline: ${result.requirements.length} requirements, ${result.clarificationQuestions.length} questions.`,
          payload: { analysisMode: result.analysisMode, fallbackCode: result.fallbackCode, unverifiedEvidence: unverified, priced: cost.priced },
          ...audit,
        },
      ],
    };
  },

  async draft_questions({ deps, run, project, limits }) {
    const policy = resolvePolicy(await deps.store.getPolicy(run.userId, run.projectId));
    if (run.facts.round >= roundLimit(limits, policy)) return { pause: "too_many_rounds", events: [] };
    const draft = await callTool(
      draftQuestions,
      {
        round: run.facts.round,
        ownerName: run.owner.name,
        recipient: policy.allowedRecipients[0] ?? "",
        tone: policy.tone,
        signature: policy.signature,
        maxListed: policy.maxQuestionsPerEmail,
      },
      { project, analyze: deps.analyze, now: deps.now() }
    );
    if (!draft) {
      return { signal: "nothing_to_ask", events: [{ type: "triage", actor: "agent", summary: "No open questions to send." }] };
    }
    const count = draft.questionIds.length + draft.newQuestions.length;
    const decision = decide("send_email", run.level, { purpose: "questions", firstContact: !run.facts.lastSendPurpose, fullAutonomy: policy.fullAutonomy });
    if (decision === "refuse") return { pause: "level_locked", events: [] };
    if (decision === "suggest") {
      return {
        pause: "observe_only",
        events: [{ type: "suggestion", actor: "agent", summary: `Would email the client ${count} questions with a review link.`, payload: { draft } }],
      };
    }
    const approval = newApproval(
      deps,
      run,
      "send_email",
      draft,
      `Send ${count} question${count === 1 ? "" : "s"} to the client`,
      draft.recipient ? `To ${draft.recipient}, with a review link.` : "Add the client's email address, then approve.",
      policy.approvalTtlHours
    );
    const auto = decision === "auto";
    return {
      signal: "questions_ready",
      approval,
      ...(auto ? { autoApprovalId: approval.id } : {}),
      events: [
        {
          type: "approval_requested",
          actor: "agent",
          summary: auto ? `Drafted ${count} questions for the client. Sending them on its own.` : `Drafted ${count} questions for the client. Waiting for your approval.`,
          approvalId: approval.id,
        },
      ],
    };
  },

  async watch_client({ deps, run, project }) {
    const now = deps.now();
    const token = project.shareToken;
    const snapshot = token ? await deps.share.get(token) : null;
    if (!snapshot) return { pause: "link_missing", isPoll: true, events: [] };
    const payload = snapshot.payload;
    const seen = run.facts.lastClientUpdatedAt;
    const fresh = Boolean(payload.clientUpdatedAt && payload.clientUpdatedAt !== seen);

    if (!fresh) {
      const idle = run.facts.idlePolls + 1;
      const delayMs = Math.min(MIN_POLL_MS * 2 ** Math.min(idle - 1, 8), MAX_POLL_MS);
      const facts: Partial<RunFacts> = { idlePolls: idle, lastPolledAt: now };
      const policy = resolvePolicy(await deps.store.getPolicy(run.userId, run.projectId));
      const waitingSince = run.facts.waitingSince;
      const due = waitingSince && Date.parse(now) - Date.parse(waitingSince) >= policy.nudgeAfterDays * DAY_MS;
      if (!policy.remindClient || !due || run.facts.nudgedThisRound) return { signal: "no_change", isPoll: true, delayMs, facts, events: [] };

      const draft = draftNudgeEmail(project, {
        ownerName: run.owner.name,
        recipient: policy.allowedRecipients[0] ?? "",
        purpose: run.facts.lastSendPurpose ?? "questions",
        tone: policy.tone,
        signature: policy.signature,
      });
      const decision = decide("send_email", run.level, { purpose: "nudge", firstContact: !run.facts.lastSendPurpose, fullAutonomy: policy.fullAutonomy });
      if (decision === "suggest" || decision === "refuse") {
        return {
          signal: "nudge_ready",
          isPoll: true,
          delayMs,
          facts: { ...facts, nudgedThisRound: true },
          events: [{ type: "suggestion", actor: "agent", summary: `No reply in ${policy.nudgeAfterDays} days. Would send a short follow-up.`, payload: { draft } }],
        };
      }
      const approval = newApproval(deps, run, "send_email", draft, "Send a follow-up to the client", `No reply in ${policy.nudgeAfterDays} days.`, policy.approvalTtlHours);
      // A nudge doesn't hold the run: the agent keeps watching while it waits for approval.
      await deps.store.createApproval(approval);
      const auto = decision === "auto";
      return {
        signal: "nudge_ready",
        isPoll: true,
        delayMs,
        facts: { ...facts, nudgedThisRound: true },
        ...(auto ? { autoApprovalId: approval.id } : {}),
        events: [
          {
            type: "approval_requested",
            actor: "agent",
            summary: auto ? "No reply yet. Sending a follow-up on its own." : "No reply yet. Drafted a follow-up for your approval.",
            approvalId: approval.id,
          },
        ],
      };
    }

    let merged: ReturnType<typeof mergeClientReview> | null = null;
    const saved = await applyWithRetry(deps.projects, run.userId, run.projectId, (p) => {
      merged = mergeClientReview(p, payload, now);
      return merged.project;
    });
    if (!saved.ok || !merged) throw new Error(`Couldn't record the client's answers (${saved.ok ? "no change" : saved.reason}).`);
    const m = merged as ReturnType<typeof mergeClientReview>;
    const parts = [
      m.answersAdded ? `${m.answersAdded} answer${m.answersAdded === 1 ? "" : "s"}` : "",
      m.answersConflicting ? `${m.answersConflicting} answer${m.answersConflicting === 1 ? "" : "s"} that differ from yours` : "",
      m.newChangeRequests.length ? `${m.newChangeRequests.length} change request${m.newChangeRequests.length === 1 ? "" : "s"}` : "",
      m.newComments.length ? `${m.newComments.length} comment${m.newComments.length === 1 ? "" : "s"}` : "",
    ].filter(Boolean);
    const who = payload.reviewerName?.trim() || "The client";
    const events: NewEvent[] = [
      {
        type: "client_activity",
        actor: "client",
        summary: m.becameApproved ? `${who} approved the brief.` : `${who} sent ${parts.join(", ") || "an update"}.`,
        payload: { answersAdded: m.answersAdded, answersConflicting: m.answersConflicting, changeRequests: m.newChangeRequests.length, comments: m.newComments.length },
        sourceIds: [`share:${token}`],
      },
    ];
    const facts: Partial<RunFacts> = { lastClientUpdatedAt: payload.clientUpdatedAt, idlePolls: 0, lastPolledAt: now };
    const pendingClientProposals = Object.values(saved.project.questionStates).some(
      (s) => s.answeredBy === "client" && s.proposedUpdate?.status === "pending"
    );
    const feedback = pendingClientFeedback(saved.project);
    const pendingFeedback = feedback.changes.length + feedback.vagueChanges.length + feedback.conflicts.length > 0;

    // Anything the client asked for is acted on before their approval is taken as final.
    if (payload.status === "approved" && !pendingClientProposals && !pendingFeedback) return { signal: "client_signed", isPoll: true, facts, events };
    if (m.becameChangesRequested || pendingFeedback) return { signal: "changes_requested", isPoll: true, facts, events };
    if (pendingClientProposals) return { signal: "answers_received", isPoll: true, facts, events };
    return { signal: "no_change", isPoll: true, delayMs: MIN_POLL_MS, facts, events };
  },

  async propose_updates({ deps, run, project }) {
    const now = deps.now();
    const preview = await callTool(ingestReply, {}, { project, analyze: deps.analyze, now });
    const feedback = pendingClientFeedback(project);

    // A change the client described becomes a proposed edit; the model words it when it can.
    const rewrites = new Map<string, string>();
    for (const c of feedback.changes) {
      let after: string | null = null;
      if (deps.rewriteRequirement) {
        try {
          after = (await deps.rewriteRequirement({ title: c.title, before: c.before, change: c.note }))?.trim() || null;
        } catch {
          after = null;
        }
      }
      rewrites.set(c.requirementId, after && after !== c.before.trim() ? after : appendChange(c.before, c.note));
    }

    // Store the answers and change notes as sources first, so every proposed change quotes stored text.
    // Anything unclear (a change with no note, an answer that differs from the owner's) becomes a
    // question for the client, which the next round sends.
    let changeItems: UpdateItem[] = [];
    let clarifications = 0;
    const saved = await applyWithRetry(deps.projects, run.userId, run.projectId, (p) => {
      let next = ingestClientAnswers(p, now).project;
      changeItems = [];
      clarifications = 0;
      const fresh = pendingClientFeedback(next);
      for (const c of fresh.changes) {
        const built = changeRequestItem(next, c, rewrites.get(c.requirementId) ?? appendChange(c.before, c.note), now);
        next = built.project;
        if (built.item) changeItems.push(built.item);
      }
      const asked = clarificationQuestions(fresh);
      for (const q of asked) next = addClarificationQuestion(next, q.question);
      clarifications = asked.length;
      if (fresh.vagueChanges.length && next.clientReview) {
        const decisions = { ...next.clientReview.decisions };
        for (const v of fresh.vagueChanges) decisions[v.requirementId] = { ...decisions[v.requirementId], handled: true, resolution: "asked" };
        next = { ...next, clientReview: { ...next.clientReview, decisions } };
      }
      return next;
    });
    if (!saved.ok) throw new Error(`Couldn't store the client's answers (${saved.reason}).`);
    const sources = getProjectSources(saved.project);
    const answerItems = preview.draft.items.length ? verifiedUpdateItems(ingestClientAnswers(saved.project, now).draft.items, sources) : [];
    const items = [...answerItems, ...verifiedUpdateItems(changeItems, sources)];
    const draft: ApplyUpdatesDraft = { items, leftOpen: preview.draft.leftOpen };
    const dropped = preview.draft.items.length + changeItems.length - items.length;
    const askedNote = clarifications
      ? ` ${clarifications} point${clarifications === 1 ? " needs" : "s need"} the client to clarify; they go in the next email.`
      : "";

    if (items.length === 0) {
      return {
        signal: "no_updates",
        events: [
          {
            type: "client_activity",
            actor: "agent",
            summary: clarifications
              ? `The client's feedback needs clarifying before the brief changes.${askedNote}`
              : preview.draft.leftOpen.length
                ? `${preview.draft.leftOpen.length} answer${preview.draft.leftOpen.length === 1 ? " doesn't" : "s don't"} settle the question yet.`
                : dropped
                  ? "No change could be quoted exactly, so none is proposed."
                  : "Nothing in the answers changes the brief.",
            payload: { leftOpen: preview.draft.leftOpen, clarifications, dropped },
          },
        ],
      };
    }
    const policy = resolvePolicy(await deps.store.getPolicy(run.userId, run.projectId));
    const decision = decide("apply_updates", run.level, { fullAutonomy: policy.fullAutonomy });
    if (decision === "refuse") return { pause: "level_locked", events: [] };
    const changes = items.filter((i) => i.kind === "change_request").length;
    const what = changes === items.length ? "the client's change requests" : changes ? "the client's answers and change requests" : "the client's answers";
    if (decision === "suggest") {
      return {
        pause: "observe_only",
        events: [{ type: "suggestion", actor: "agent", summary: `Would update ${items.length} item${items.length === 1 ? "" : "s"} in the brief from ${what}.${askedNote}`, payload: { draft } }],
      };
    }
    const approval = newApproval(
      deps,
      run,
      "apply_updates",
      draft,
      `Apply ${items.length} update${items.length === 1 ? "" : "s"} from ${what}`,
      (draft.leftOpen.length ? `${draft.leftOpen.length} answer${draft.leftOpen.length === 1 ? " is" : "s are"} still vague and left open.` : "Each change quotes the client's words.") + askedNote,
      policy.approvalTtlHours
    );
    return {
      signal: "updates_ready",
      ...(decision === "auto" ? { autoApprovalId: approval.id } : {}),
      gate: true,
      approval,
      events: [
        {
          type: "approval_requested",
          actor: "agent",
          summary: decision === "auto"
            ? `Applying ${items.length} brief update${items.length === 1 ? "" : "s"} from ${what} on its own (full autonomy).${askedNote}`
            : `Proposed ${items.length} brief update${items.length === 1 ? "" : "s"} from ${what}. Waiting for your approval.${askedNote}`,
          approvalId: approval.id,
          sourceIds: [...new Set(items.map((i) => i.sourceId))],
          payload: { dropped, clarifications },
        },
      ],
    };
  },

  async check_consistency({ deps, run, project, limits }) {
    const report = await callTool(checkConsistency, { askedQuestionIds: run.facts.askedQuestionIds }, { project, analyze: deps.analyze, now: deps.now() });
    await applyWithRetry(deps.projects, run.userId, run.projectId, (p) => recheckConsistency(p));
    const summary =
      report.verdict === "clean"
        ? "The brief is consistent: no open questions or contradictions."
        : report.verdict === "gaps_waiting"
          ? `${report.awaitingClient.length} question${report.awaitingClient.length === 1 ? " is" : "s are"} still with the client.`
          : `${report.notYetAsked} point${report.notYetAsked === 1 ? "" : "s"} still need asking.`;
    const events: NewEvent[] = [
      {
        type: "consistency",
        actor: "agent",
        summary,
        payload: {
          verdict: report.verdict,
          openContradictions: report.openContradictions,
          duplicateGroups: report.duplicateGroups,
          openRisks: report.openRisks,
          unverifiedEvidence: report.unverifiedEvidence,
        },
      },
    ];
    if (report.verdict === "gaps_waiting") return { signal: "gaps_waiting", delayMs: MIN_POLL_MS, events };
    const policy = resolvePolicy(await deps.store.getPolicy(run.userId, run.projectId));
    if (report.verdict === "gaps_new_round") {
      if (run.facts.round >= roundLimit(limits, policy)) return { pause: "too_many_rounds", events };
      return { signal: "gaps_new_round", events };
    }

    const draft = draftSignoffEmail(project, {
      ownerName: run.owner.name,
      recipient: policy.allowedRecipients[0] ?? "",
      tone: policy.tone,
      signature: policy.signature,
    });
    const decision = decide("send_email", run.level, { purpose: "signoff", fullAutonomy: policy.fullAutonomy });
    if (decision === "refuse") return { pause: "level_locked", events };
    if (decision === "suggest") {
      return { pause: "observe_only", events: [...events, { type: "suggestion", actor: "agent", summary: "Would ask the client to sign off the brief.", payload: { draft } }] };
    }
    const approval = newApproval(deps, run, "send_email", draft, "Ask the client to sign off the brief", draft.recipient ? `To ${draft.recipient}.` : "Add the client's email address, then approve.", policy.approvalTtlHours);
    const auto = decision === "auto";
    return {
      signal: "clean",
      approval,
      ...(auto ? { autoApprovalId: approval.id } : {}),
      events: [
        ...events,
        {
          type: "approval_requested",
          actor: "agent",
          summary: auto ? "Drafted the sign-off request. Sending it on its own (full autonomy)." : "Drafted the sign-off request. Waiting for your approval.",
          approvalId: approval.id,
        },
      ],
    };
  },

  async generate_outputs({ deps, run, project }) {
    const built = await callTool(generateOutputs, {}, { project, analyze: deps.analyze, now: deps.now() });
    // Rebuilt on the latest copy in case the owner edited the project meanwhile.
    const saved = await applyWithRetry(deps.projects, run.userId, run.projectId, (p) => {
      const rebuilt = buildOutputs(p);
      return rebuilt.tasksAdded ? rebuilt.project : null;
    });
    if (!saved.ok) throw new Error(`Couldn't save the outputs (${saved.reason}).`);
    return {
      signal: "outputs_ready",
      outcome: "Signed off by the client; requirements document and checklist built.",
      events: [
        {
          type: "outputs",
          actor: "agent",
          summary: `Built the requirements document and added ${built.tasksAdded} checklist task${built.tasksAdded === 1 ? "" : "s"}.`,
          payload: { srsCharacters: built.srsMarkdown.length, tasksAdded: built.tasksAdded },
        },
      ],
    };
  },
};

// ---------------------------------------------------------------------------------------
// Approvals
// ---------------------------------------------------------------------------------------

/** Questions that ask the client to clear up feedback the agent can't act on as it stands. */
function clarificationQuestions(feedback: ClientFeedback) {
  const out: Array<{ question: Parameters<typeof addClarificationQuestion>[1] }> = [];
  for (const v of feedback.vagueChanges) {
    out.push({
      question: {
        id: changeQuestionId(v.requirementId, v.receivedAt),
        question: `You asked for a change to "${v.title}". What should it say instead?`,
        priority: "high",
        impactArea: "Client change request",
        whyItMatters: "The change can't be made until it's clear what you want.",
        sourceType: "ambiguity",
        relatedRequirementIds: [v.requirementId],
      },
    });
  }
  for (const c of feedback.conflicts) {
    out.push({
      question: {
        id: conflictQuestionId(c.questionId),
        question: `On "${c.question}", you said "${c.theirs}", but we had noted "${c.ours}". Which one should we go with?`,
        priority: "high",
        impactArea: "Conflicting answers",
        whyItMatters: "The two answers lead to different work, so the brief needs one.",
        sourceType: "ambiguity",
        relatedRequirementIds: [],
      },
    });
  }
  return out;
}

export interface DecideResult {
  approval: Approval;
  run: AgentRun | null;
  mode?: "live" | "dry_run";
  reviewUrl?: string;
}

/** The owner's decision on an approval. Approving runs the side effect it describes, once. */
export async function decideApproval(
  deps: AgentDeps,
  input: { userId: string; approvalId: string; decision: DecideApprovalInput; actorName: string; auto?: boolean }
): Promise<DecideResult> {
  const approval = await deps.store.getApproval(input.userId, input.approvalId);
  if (!approval) throw new AgentError("NOT_FOUND", "Approval not found.", 404);
  if (approval.status !== "pending") throw new AgentError("ALREADY_DECIDED", "This was already decided.", 409);
  const now = deps.now();
  if (approval.expiresAt <= now) {
    await expireApproval(deps, approval);
    throw new AgentError("EXPIRED", "This approval expired. Resume the agent to draft it again.", 409);
  }
  const run = await deps.store.getRun(input.userId, approval.runId);
  if (!run || !run.open) throw new AgentError("RUN_ENDED", "The agent run behind this has ended.", 409);
  const isGating = run.facts.pendingApprovalId === approval.id;
  if (run.status === "paused" && isGating) throw new AgentError("RUN_PAUSED", "Resume the agent first.", 409);
  if (!isAgentEnabled(deps.env)) throw new AgentError("AGENT_DISABLED", PAUSE_REASONS.disabled, 503);

  const { decision, note, edits } = input.decision;
  if (decision === "reject") {
    const decided = await deps.store.transitionApproval(approval.id, "pending", { status: "rejected", decidedAt: now, decidedBy: input.actorName, note });
    if (!decided) throw new AgentError("ALREADY_DECIDED", "This was already decided.", 409);
    let saved: AgentRun | null = run;
    if (approval.kind === "apply_updates") {
      const items = (approval.draft as ApplyUpdatesDraft).items;
      await applyWithRetry(deps.projects, run.userId, run.projectId, (p) => items.reduce((acc, i) => rejectProposedUpdate(acc, i.questionId), p));
      saved = await advance(deps, run, "updates_rejected");
    } else if (isGating) {
      saved = await advance(deps, run, "send_rejected", { pause: "owner_rejected" });
    }
    await appendEvents(deps, saved ?? run, [
      { type: "approval_decided", actor: "user", summary: `You turned down: ${approval.title}.`, approvalId: approval.id, payload: { decision: "reject", note } },
    ]);
    return { approval: decided, run: saved };
  }

  // Approve. Apply the owner's edits to the draft first.
  let draft = approval.draft;
  // An address the owner types on the approval counts as chosen by them.
  const typedRecipient = edits?.recipient?.trim() ?? "";
  const enteredByOwner = typedRecipient.length > 0;
  if (isSendDraft(draft) && edits) {
    if (enteredByOwner && !isValidEmail(typedRecipient)) throw new AgentError("INVALID_RECIPIENT", "That email address doesn't look right.");
    draft = {
      ...draft,
      recipient: enteredByOwner ? typedRecipient : draft.recipient,
      subject: edits.subject ?? draft.subject,
      body: edits.body ?? draft.body,
    };
  }

  const decided = await deps.store.transitionApproval(approval.id, "pending", {
    status: "approved",
    decidedAt: now,
    decidedBy: input.actorName,
    note,
    draft,
    ...(edits ? { editedBy: input.actorName } : {}),
  });
  if (!decided) throw new AgentError("ALREADY_DECIDED", "This was already decided.", 409);

  try {
    if (isSendDraft(draft)) {
      const sent = await executeSend(deps, run, decided, draft, { enteredByOwner, enteredRecipient: enteredByOwner ? draft.recipient : undefined });
      const final = await deps.store.transitionApproval(decided.id, "approved", { result: { mode: sent.mode, reviewUrl: sent.reviewUrl } });
      let saved: AgentRun | null = run;
      if (draft.purpose === "nudge") {
        saved = await deps.store.getRun(run.userId, run.id);
      } else {
        saved = await advance(deps, run, "send_approved", {
          facts: (f) => ({
            ...(draft.purpose === "questions"
              ? { round: f.round + 1, askedQuestionIds: [...new Set([...f.askedQuestionIds, ...draft.questionIds, ...draft.newQuestions.map((q) => q.id)])] }
              : {}),
            waitingSince: now,
            nudgedThisRound: false,
            idlePolls: 0,
            lastSendPurpose: draft.purpose,
            lastClientUpdatedAt: sent.lastClientUpdatedAt ?? f.lastClientUpdatedAt,
          }),
        });
      }
      await appendEvents(deps, saved ?? run, [
        input.auto
          ? { type: "approval_decided", actor: "agent", summary: `Went ahead on its own: ${approval.title}.`, approvalId: approval.id, payload: { decision: "approve", auto: true } }
          : { type: "approval_decided", actor: "user", summary: `You approved: ${approval.title}.`, approvalId: approval.id, payload: { decision: "approve", edited: Boolean(edits) } },
        sent.event,
      ]);
      return { approval: final ?? decided, run: saved, mode: sent.mode, reviewUrl: sent.reviewUrl };
    }

    const applied = await executeApply(deps, run, draft as ApplyUpdatesDraft, edits?.itemIds, input.actorName);
    const final = await deps.store.transitionApproval(decided.id, "approved", { result: applied.result });
    const saved = await advance(deps, run, "updates_approved");
    await appendEvents(deps, saved ?? run, [
      input.auto
        ? { type: "approval_decided", actor: "agent", summary: `Went ahead on its own: ${approval.title}.`, approvalId: approval.id, payload: { decision: "approve", auto: true } }
        : { type: "approval_decided", actor: "user", summary: `You approved: ${approval.title}.`, approvalId: approval.id, payload: { decision: "approve" } },
      applied.event,
    ]);
    return { approval: final ?? decided, run: saved };
  } catch (error) {
    // Put it back so the owner can fix the draft and try again. The side effect didn't happen,
    // or (for a live send) its idempotency key stops a second delivery.
    const message = error instanceof AgentError ? error.message : "Something went wrong. Nothing was sent.";
    await deps.store.transitionApproval(decided.id, "approved", { status: "pending", decidedAt: undefined, decidedBy: undefined, note: message });
    throw error instanceof AgentError ? error : new AgentError("EXECUTION_FAILED", message, 500);
  }
}

async function advance(
  deps: AgentDeps,
  run: AgentRun,
  signal: AgentSignal,
  options: { pause?: keyof typeof PAUSE_REASONS; facts?: (f: RunFacts) => Partial<RunFacts> } = {}
): Promise<AgentRun | null> {
  const now = deps.now();
  return updateRun(deps, run.userId, run.id, (r) => {
    const state = transition(r.state, signal);
    const status: AgentRunStatus = options.pause ? "paused" : statusFor(state);
    return {
      ...r,
      state,
      status,
      nextRunAt: status === "active" || status === "waiting_on_client" ? now : null,
      facts: {
        ...r.facts,
        ...(options.facts ? options.facts(r.facts) : {}),
        pendingApprovalId: undefined,
        pauseReason: options.pause,
        repeatCount: 0,
      },
    };
  });
}

async function executeSend(
  deps: AgentDeps,
  run: AgentRun,
  approval: Approval,
  draft: SendEmailDraft,
  options: { enteredByOwner: boolean; enteredRecipient?: string }
): Promise<{ mode: "live" | "dry_run"; reviewUrl: string; lastClientUpdatedAt?: string; event: NewEvent }> {
  const now = deps.now();
  const storedPolicy = await deps.store.getPolicy(run.userId, run.projectId);
  const rules = resolvePolicy(storedPolicy);
  const sentToday = await deps.store.countSendsSince(run.userId, addMs(now, -DAY_MS));
  const check = checkSend(draft, rules, { now: new Date(now), sentToday, enteredByOwner: options.enteredByOwner });
  if (!check.ok) throw new AgentError("SEND_BLOCKED", check.reason);

  // New questions (from contradictions) join the project, then the link is published with them.
  if (draft.newQuestions.length) {
    const added = await applyWithRetry(deps.projects, run.userId, run.projectId, (p) =>
      draft.newQuestions.reduce(
        (acc, q) =>
          addClarificationQuestion(acc, {
            id: q.id,
            question: q.question,
            priority: "medium",
            impactArea: "Consistency",
            whyItMatters: q.whyItMatters,
            sourceType: "ambiguity",
            relatedRequirementIds: q.relatedRequirementIds,
          }),
        p
      )
    );
    if (!added.ok) throw new AgentError("PROJECT_CONFLICT", "The project changed too often to save. Try again.", 409);
  }
  const current = await deps.projects.get(run.userId, run.projectId);
  if (!current) throw new AgentError("PROJECT_NOT_FOUND", "The project is gone.", 404);
  const link = await deps.share.publish(run.userId, current.project);
  // Same as sharing by hand: a new share starts a round of client review.
  const linked = await applyWithRetry(deps.projects, run.userId, run.projectId, (p) => {
    const status = p.status === "draft" || p.status === "changes_requested" ? "awaiting_review" : p.status;
    return p.shareToken === link.token && p.shareOwnerKey === link.ownerKey && p.status === status
      ? null
      : { ...p, shareToken: link.token, shareOwnerKey: link.ownerKey, status };
  });
  if (!linked.ok) throw new AgentError("PROJECT_CONFLICT", "The project changed too often to save. Try again.", 409);
  const snapshot = await deps.share.get(link.token);
  const reviewUrl = `${deps.appUrl.replace(/\/+$/, "")}/review/${link.token}`;

  const mail = {
    userId: run.userId,
    to: draft.recipient.trim(),
    subject: fillReviewLink(draft.subject, reviewUrl),
    text: fillReviewLink(draft.body, reviewUrl),
    replyTo: run.owner.email,
    idempotencyKey: approval.idempotencyKey,
  };
  const result = await deps.mailer.send(mail);
  if (!result.ok) throw new AgentError("SEND_FAILED", `The email didn't go out: ${result.reason}`, 502);

  const announced = draft.announcedRequirementIds ?? [];
  if (announced.length) {
    // Told once: later emails don't list the same changes again.
    await applyWithRetry(deps.projects, run.userId, run.projectId, (p) => {
      const decisions = { ...(p.clientReview?.decisions ?? {}) };
      let changed = false;
      for (const id of announced) {
        if (decisions[id] && !decisions[id].announced) {
          decisions[id] = { ...decisions[id], announced: true };
          changed = true;
        }
      }
      return changed && p.clientReview ? { ...p, clientReview: { ...p.clientReview, decisions } } : null;
    });
  }

  if (options.enteredRecipient) {
    // The owner typed this address on the approval; keep it for follow-ups on this project.
    const addr = normalizeEmail(options.enteredRecipient);
    if (!rules.allowedRecipients.map(normalizeEmail).includes(addr)) {
      await deps.store.putPolicy({ ...rules, allowedRecipients: [...rules.allowedRecipients, addr].slice(0, 50), userId: run.userId, projectId: run.projectId, updatedAt: now });
    }
  }

  const label = draft.purpose === "questions" ? "the questions" : draft.purpose === "signoff" ? "the sign-off request" : "a follow-up";
  if ((result.mode ?? deps.mailer.mode) === "live") {
    await deps.store.recordSend({ userId: run.userId, projectId: run.projectId, runId: run.id, approvalId: approval.id, at: now, to: mail.to });
    return {
      mode: "live",
      reviewUrl,
      lastClientUpdatedAt: snapshot?.payload.clientUpdatedAt,
      event: { type: "sent", actor: "agent", summary: `Emailed ${label} to ${mail.to}.`, approvalId: approval.id, payload: { to: mail.to, subject: mail.subject, messageId: result.id } },
    };
  }
  return {
    mode: "dry_run",
    reviewUrl,
    lastClientUpdatedAt: snapshot?.payload.clientUpdatedAt,
    event: {
      type: "send_dry_run",
      actor: "agent",
      summary: `Dry run: didn't email ${label}. Send the review link yourself.`,
      approvalId: approval.id,
      payload: { to: mail.to, subject: mail.subject, reviewUrl, body: mail.text },
    },
  };
}

async function executeApply(
  deps: AgentDeps,
  run: AgentRun,
  draft: ApplyUpdatesDraft,
  itemIds: string[] | undefined,
  actorName: string
): Promise<{ result: Record<string, unknown>; event: NewEvent }> {
  const selected = new Set(itemIds ?? draft.items.map((i) => i.id));
  let applied: UpdateItem[] = [];
  let skipped = 0;
  const saved = await applyWithRetry(deps.projects, run.userId, run.projectId, (p) => {
    applied = [];
    skipped = 0;
    const sources = getProjectSources(p);
    let next: WorkspaceProject = { ...p, versions: [...p.versions, createSnapshot(p, "Before agent update", AGENT_ACTOR)] };
    for (const item of draft.items) {
      if (item.kind === "change_request") {
        const reqId = item.targetRequirementId ?? "";
        const decision = next.clientReview?.decisions[reqId];
        const ref = { sourceId: item.sourceId, start: item.start, end: item.end, quote: item.quote };
        const pending = decision?.decision === "changes_requested" && !decision.handled;
        const exists = next.analysis?.requirements.some((r) => r.id === reqId);
        if (!pending || !exists || (selected.has(item.id) && !verifyEvidenceRef(sources, ref))) {
          skipped++;
          continue;
        }
        if (selected.has(item.id)) {
          next = updateRequirement(next, reqId, { description: item.after }, "ai_assistant");
          applied.push(item);
        }
        const resolution: "applied" | "kept" = selected.has(item.id) ? "applied" : "kept";
        next = {
          ...next,
          clientReview: next.clientReview && {
            ...next.clientReview,
            decisions: { ...next.clientReview.decisions, [reqId]: { ...decision, handled: true, resolution, announced: false } },
          },
        };
        continue;
      }
      const proposal = next.questionStates[item.questionId]?.proposedUpdate;
      if (!selected.has(item.id)) {
        next = rejectProposedUpdate(next, item.questionId);
        continue;
      }
      const ref = { sourceId: item.sourceId, start: item.start, end: item.end, quote: item.quote };
      if (!proposal || proposal.status !== "pending" || !verifyEvidenceRef(sources, ref)) {
        skipped++;
        continue;
      }
      next = applyProposedUpdate(next, proposal, { source: "agent", actor: `${AGENT_ACTOR} (approved by ${actorName})`, evidenceRef: ref });
      applied.push(item);
    }
    return recheckConsistency(next);
  });
  if (!saved.ok) throw new AgentError("PROJECT_CONFLICT", "The project changed too often to save. Try again.", 409);
  const rejected = draft.items.filter((i) => !selected.has(i.id)).length;
  return {
    result: { applied: applied.length, rejected, skipped },
    event: {
      type: "updates_applied",
      actor: "agent",
      summary: `Updated ${applied.length} item${applied.length === 1 ? "" : "s"} in the brief${rejected ? `; ${rejected} left as they were` : ""}.`,
      sourceIds: [...new Set(applied.map((i) => i.sourceId))],
      payload: { applied: applied.map((i) => i.id), rejected, skipped, unverifiedEvidence: findUnverifiedEvidence(saved.project).length },
    },
  };
}

async function expireApproval(deps: AgentDeps, approval: Approval) {
  const expired = await deps.store.transitionApproval(approval.id, "pending", { status: "expired", decidedAt: deps.now() });
  if (!expired) return;
  const run = await deps.store.getRun(approval.userId, approval.runId);
  if (!run || !run.open) return;
  let saved: AgentRun | null = run;
  if (run.facts.pendingApprovalId === approval.id) {
    saved = await updateRun(deps, run.userId, run.id, (r) => ({
      ...r,
      status: "paused",
      nextRunAt: null,
      facts: { ...r.facts, pendingApprovalId: undefined, pauseReason: "approval_expired" },
    }));
  }
  await appendEvents(deps, saved ?? run, [
    { type: "approval_decided", actor: "system", summary: `Expired without an answer: ${approval.title}.`, approvalId: approval.id, payload: { decision: "expired" } },
  ]);
}

// ---------------------------------------------------------------------------------------
// The worker tick
// ---------------------------------------------------------------------------------------

export interface TickResult {
  enabled: boolean;
  expired: number;
  processed: number;
  failed: number;
  stoppedEarly: boolean;
}

/** One pass of the worker: expire old approvals, then run due steps until the time budget is used. */
export async function tick(
  deps: AgentDeps,
  options: { workerId?: string; maxJobs?: number; deadlineMs?: number } = {}
): Promise<TickResult> {
  if (!isAgentEnabled(deps.env)) return { enabled: false, expired: 0, processed: 0, failed: 0, stoppedEarly: false };
  const workerId = options.workerId ?? `worker-${crypto.randomUUID()}`;
  const expiredList = await deps.store.listExpiredApprovals(deps.now());
  for (const a of expiredList) await expireApproval(deps, a);

  const result = await drainQueue({
    lease: () => deps.store.leaseNext(workerId, deps.now(), LEASE_MS),
    release: (run) => deps.store.releaseLease(run.id, workerId),
    handle: async (run) => {
      await runStep(deps, run);
    },
    maxJobs: options.maxJobs ?? 25,
    deadlineMs: options.deadlineMs ?? 45_000,
    onError: (run, error) =>
      console.error(JSON.stringify({ event: "agent_step_failed", runId: run.id, error: error instanceof Error ? error.message : String(error) })),
  });
  return { enabled: true, expired: expiredList.length, ...result };
}

/**
 * Runs one run's due steps right away (bounded), so the owner sees progress without waiting
 * for the background tick. Used after the owner starts, resumes or approves something, and
 * while their workspace is open.
 */
export async function kickRun(
  deps: AgentDeps,
  runId: string,
  options: { maxSteps?: number; deadlineMs?: number } = {}
): Promise<number> {
  if (!isAgentEnabled(deps.env)) return 0;
  const workerId = `kick-${crypto.randomUUID()}`;
  const result = await drainQueue({
    lease: () => deps.store.leaseNext(workerId, deps.now(), LEASE_MS, runId),
    release: (run) => deps.store.releaseLease(run.id, workerId),
    handle: async (run) => {
      await runStep(deps, run);
    },
    maxJobs: options.maxSteps ?? 4,
    deadlineMs: options.deadlineMs ?? 20_000,
  });
  return result.processed;
}
