import type { AgentRun, RunBudget } from "@/types/agent";

/**
 * Hard limits per run. Reaching one pauses the run with a reason; the owner can raise the
 * limit (env) and resume. These sit on top of the app's AI_ENABLED switch and daily AI budget.
 */
export interface BudgetLimits {
  maxSteps: number;
  maxPolls: number;
  maxModelCalls: number;
  maxTokens: number;
  maxCostUsd: number;
  /** The same step repeating this many times without progress counts as a loop. */
  maxRepeats: number;
  /** Consecutive transient model failures before the run pauses (circuit breaker). */
  maxModelFailures: number;
  /** Question rounds before the run stops asking and hands back to the owner. */
  maxRounds: number;
}

type Env = Record<string, string | undefined>;

function envNumber(name: string, fallback: number, env: Env): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function getBudgetLimits(env: Env = process.env): BudgetLimits {
  return {
    maxSteps: envNumber("AGENT_MAX_STEPS", 60, env),
    maxPolls: envNumber("AGENT_MAX_POLLS", 1000, env),
    maxModelCalls: envNumber("AGENT_MAX_MODEL_CALLS", 5, env),
    maxTokens: envNumber("AGENT_MAX_TOKENS", 200_000, env),
    maxCostUsd: envNumber("AGENT_MAX_COST_USD", 1, env),
    maxRepeats: envNumber("AGENT_MAX_REPEATS", 5, env),
    maxModelFailures: envNumber("AGENT_MAX_MODEL_FAILURES", 3, env),
    maxRounds: envNumber("AGENT_MAX_ROUNDS", 4, env),
  };
}

/** The kill switch. AGENT_ENABLED=false stops every run from being picked up or started. */
export function isAgentEnabled(env: Env = process.env): boolean {
  return (env.AGENT_ENABLED ?? "true").trim().toLowerCase() !== "false";
}

export function emptyBudget(): RunBudget {
  return { steps: 0, polls: 0, modelCalls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, latencyMs: 0 };
}

export type BudgetCheck = { ok: true } | { ok: false; reason: string; limit: keyof BudgetLimits };

/** Checked before every step. `willCallModel` also checks the model limits up front. */
export function checkBudget(
  run: Pick<AgentRun, "budget" | "facts">,
  limits: BudgetLimits,
  { willCallModel = false }: { willCallModel?: boolean } = {}
): BudgetCheck {
  const b = run.budget;
  if (b.steps >= limits.maxSteps) return { ok: false, limit: "maxSteps", reason: `Step limit reached (${limits.maxSteps}).` };
  if (b.polls >= limits.maxPolls) return { ok: false, limit: "maxPolls", reason: `Check limit reached (${limits.maxPolls}).` };
  if (limits.maxCostUsd > 0 && b.costUsd >= limits.maxCostUsd) {
    return { ok: false, limit: "maxCostUsd", reason: `Cost limit reached (USD ${limits.maxCostUsd.toFixed(2)}).` };
  }
  if (b.inputTokens + b.outputTokens >= limits.maxTokens) {
    return { ok: false, limit: "maxTokens", reason: `Token limit reached (${limits.maxTokens}).` };
  }
  if (willCallModel && b.modelCalls >= limits.maxModelCalls) {
    return { ok: false, limit: "maxModelCalls", reason: `Model call limit reached (${limits.maxModelCalls}).` };
  }
  if (run.facts.repeatCount >= limits.maxRepeats) {
    return { ok: false, limit: "maxRepeats", reason: "The same step kept repeating without progress." };
  }
  return { ok: true };
}

export interface ModelPricing {
  inputPerMTok: number;
  outputPerMTok: number;
}

/** Prices come from env so they track the provider's price list; 0 means "not priced". */
export function getModelPricing(env: Env = process.env): ModelPricing {
  return {
    inputPerMTok: envNumber("AGENT_PRICE_INPUT_PER_MTOK", 0, env),
    outputPerMTok: envNumber("AGENT_PRICE_OUTPUT_PER_MTOK", 0, env),
  };
}

/** Rough count for providers that return no usage: about four characters per token. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface ModelCallCost {
  input: number;
  output: number;
  estimated: boolean;
  costUsd: number;
  priced: boolean;
}

export function costOfCall(
  usage: { inputTokens: number; outputTokens: number } | undefined,
  fallbackText: { prompt: string; output: string },
  pricing: ModelPricing
): ModelCallCost {
  const input = usage?.inputTokens ?? estimateTokens(fallbackText.prompt);
  const output = usage?.outputTokens ?? estimateTokens(fallbackText.output);
  const priced = pricing.inputPerMTok > 0 || pricing.outputPerMTok > 0;
  const costUsd = (input * pricing.inputPerMTok + output * pricing.outputPerMTok) / 1_000_000;
  return { input, output, estimated: !usage, costUsd: Math.round(costUsd * 1e6) / 1e6, priced };
}

/** Adds a model call to the run's totals. */
export function addModelCall(budget: RunBudget, cost: ModelCallCost, latencyMs: number): RunBudget {
  return {
    ...budget,
    modelCalls: budget.modelCalls + 1,
    inputTokens: budget.inputTokens + cost.input,
    outputTokens: budget.outputTokens + cost.output,
    costUsd: Math.round((budget.costUsd + cost.costUsd) * 1e6) / 1e6,
    latencyMs: budget.latencyMs + latencyMs,
  };
}
