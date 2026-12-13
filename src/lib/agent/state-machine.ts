import type { AgentRunStatus, AgentState } from "@/types/agent";

/**
 * The clarification loop as a fixed table. A step reports a signal; this table alone decides
 * the next state. No model output can move a run to a state the table doesn't allow.
 */
export type AgentSignal =
  | "triage_ok"
  | "not_a_request"
  | "analyzed"
  | "questions_ready"
  | "nothing_to_ask"
  | "send_approved"
  | "send_rejected"
  | "no_change"
  | "answers_received"
  | "client_signed"
  | "changes_requested"
  | "nudge_ready"
  | "updates_ready"
  | "no_updates"
  | "updates_approved"
  | "updates_rejected"
  | "gaps_waiting"
  | "gaps_new_round"
  | "clean"
  | "outputs_ready"
  | "fail"
  | "cancel";

/** What the runner does in each state. Gate and end states have no phase: a person or nothing acts. */
export type AgentPhase =
  | "triage"
  | "analyze"
  | "draft_questions"
  | "watch_client"
  | "propose_updates"
  | "check_consistency"
  | "generate_outputs";

const PHASES: Partial<Record<AgentState, AgentPhase>> = {
  received: "triage",
  triaged: "analyze",
  analyzed: "draft_questions",
  waiting_on_client: "watch_client",
  ready_for_signoff: "watch_client",
  reply_ingested: "propose_updates",
  brief_updated: "check_consistency",
  outputs_built: "generate_outputs",
};

/** States that wait for the owner's approval. Nothing polls them. */
export const GATE_STATES: readonly AgentState[] = ["questions_drafted", "signoff_drafted"];
export const END_STATES: readonly AgentState[] = ["done", "failed", "cancelled"];

const TABLE: Partial<Record<AgentState, Partial<Record<AgentSignal, AgentState>>>> = {
  received: { triage_ok: "triaged", not_a_request: "failed" },
  triaged: { analyzed: "analyzed" },
  analyzed: { questions_ready: "questions_drafted", nothing_to_ask: "brief_updated" },
  questions_drafted: { send_approved: "waiting_on_client", send_rejected: "analyzed" },
  waiting_on_client: {
    no_change: "waiting_on_client",
    nudge_ready: "waiting_on_client",
    answers_received: "reply_ingested",
    client_signed: "outputs_built",
    changes_requested: "reply_ingested",
  },
  reply_ingested: {
    updates_ready: "reply_ingested",
    no_updates: "brief_updated",
    updates_approved: "brief_updated",
    updates_rejected: "brief_updated",
  },
  brief_updated: { gaps_waiting: "waiting_on_client", gaps_new_round: "analyzed", clean: "signoff_drafted" },
  signoff_drafted: { send_approved: "ready_for_signoff", send_rejected: "brief_updated" },
  ready_for_signoff: {
    no_change: "ready_for_signoff",
    nudge_ready: "ready_for_signoff",
    client_signed: "outputs_built",
    answers_received: "reply_ingested",
    changes_requested: "reply_ingested",
  },
  outputs_built: { outputs_ready: "done" },
};

export function phaseFor(state: AgentState): AgentPhase | null {
  return PHASES[state] ?? null;
}

export function isGate(state: AgentState): boolean {
  return GATE_STATES.includes(state);
}

export function isEnd(state: AgentState): boolean {
  return END_STATES.includes(state);
}

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: AgentState,
    readonly signal: AgentSignal
  ) {
    super(`No transition from "${from}" on "${signal}".`);
    this.name = "InvalidTransitionError";
  }
}

/** The next state for a signal. `fail` and `cancel` work from any state that hasn't ended. */
export function transition(from: AgentState, signal: AgentSignal): AgentState {
  if (isEnd(from)) throw new InvalidTransitionError(from, signal);
  if (signal === "fail") return "failed";
  if (signal === "cancel") return "cancelled";
  const next = TABLE[from]?.[signal];
  if (!next) throw new InvalidTransitionError(from, signal);
  return next;
}

export function canTransition(from: AgentState, signal: AgentSignal): boolean {
  try {
    transition(from, signal);
    return true;
  } catch {
    return false;
  }
}

/**
 * The run's status for a state. `gate` marks a step that left an approval open in a state
 * that is otherwise worked by the runner (e.g. updates waiting in reply_ingested).
 */
export function statusFor(state: AgentState, { gate = false }: { gate?: boolean } = {}): AgentRunStatus {
  if (state === "done") return "completed";
  if (state === "failed") return "failed";
  if (state === "cancelled") return "cancelled";
  if (gate || isGate(state)) return "awaiting_approval";
  if (state === "waiting_on_client" || state === "ready_for_signoff") return "waiting_on_client";
  return "active";
}

/** Every state the table can reach, for tests and docs. */
export function reachableStates(start: AgentState = "received"): Set<AgentState> {
  const seen = new Set<AgentState>([start]);
  const queue: AgentState[] = [start];
  while (queue.length) {
    const s = queue.shift()!;
    for (const next of Object.values(TABLE[s] ?? {})) {
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}
