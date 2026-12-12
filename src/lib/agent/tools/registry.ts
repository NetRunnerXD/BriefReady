import { z } from "zod";
import { EmailToneSchema } from "@/types/agent";
import type { WorkspaceProject } from "@/types/project";
import { findUnverifiedEvidence } from "@/lib/analysis/sources";
import type { Analyzer } from "../ports";
import { draftQuestionEmail, openQuestions } from "./drafting";
import { ingestClientAnswers } from "./ingest";
import { assessConsistency } from "./consistency";
import { buildOutputs } from "./outputs";

/**
 * The tools the agent's steps (and, later, a planner model) can call. Every tool here is
 * read-only: it computes a value from the project and never writes, sends or publishes.
 * Side effects (sending to the client, applying updates) are not tools; they are intents that
 * become approvals, and only the owner's approval runs them.
 */
export interface ToolContext {
  project: WorkspaceProject;
  analyze: Analyzer;
  now: string;
}

export interface AgentTool<I extends z.ZodType = z.ZodType, O = unknown> {
  name: string;
  description: string;
  input: I;
  sideEffect: "none";
  run(input: z.infer<I>, ctx: ToolContext): Promise<O>;
}

export function defineTool<I extends z.ZodType, O>(tool: AgentTool<I, O>): AgentTool<I, O> {
  return tool;
}

export const readProject = defineTool({
  name: "read_project",
  description: "Summarise the project: requirement counts, open questions and evidence checks.",
  input: z.object({}),
  sideEffect: "none",
  async run(_input, { project }) {
    const reqs = project.analysis?.requirements ?? [];
    return {
      hasAnalysis: Boolean(project.analysis),
      requirements: reqs.length,
      confirmed: reqs.filter((r) => r.status === "confirmed").length,
      openQuestions: openQuestions(project).length,
      openContradictions: project.contradictions.filter((c) => c.resolutionStatus === "open").length,
      unverifiedEvidence: findUnverifiedEvidence(project).length,
    };
  },
});

export const analyzeRequest = defineTool({
  name: "analyze_request",
  description: "Extract requirements, questions and risks from the client's request text.",
  input: z.object({ requestText: z.string().min(1).max(50_000) }),
  sideEffect: "none",
  async run(input, { analyze }) {
    return analyze(input.requestText);
  },
});

export const draftQuestions = defineTool({
  name: "draft_questions",
  description: "Draft the email that asks the client this round's open questions (not sent).",
  input: z.object({
    round: z.number().int().min(0),
    ownerName: z.string().max(120),
    recipient: z.string().max(254),
    tone: EmailToneSchema.optional(),
    signature: z.string().max(500).optional(),
    maxListed: z.number().int().min(1).max(20).optional(),
  }),
  sideEffect: "none",
  async run(input, { project }) {
    return draftQuestionEmail(project, input);
  },
});

export const ingestReply = defineTool({
  name: "ingest_reply",
  description: "Turn the client's answers into proposed brief updates, each quoting the answer exactly.",
  input: z.object({}),
  sideEffect: "none",
  async run(_input, { project, now }) {
    return ingestClientAnswers(project, now);
  },
});

export const checkConsistency = defineTool({
  name: "check_consistency",
  description: "Re-run contradiction, duplicate and risk checks and say whether the brief is ready to sign off.",
  input: z.object({ askedQuestionIds: z.array(z.string().max(100)).max(500) }),
  sideEffect: "none",
  async run(input, { project }) {
    return assessConsistency(project, input.askedQuestionIds);
  },
});

export const generateOutputs = defineTool({
  name: "generate_outputs",
  description: "Build the requirements document and build checklist from the signed-off brief.",
  input: z.object({}),
  sideEffect: "none",
  async run(_input, { project }) {
    return buildOutputs(project);
  },
});

export const AGENT_TOOLS = [readProject, analyzeRequest, draftQuestions, ingestReply, checkConsistency, generateOutputs] as const;

export type AgentToolName = (typeof AGENT_TOOLS)[number]["name"];

export function getTool(name: string): AgentTool | undefined {
  return (AGENT_TOOLS as readonly AgentTool[]).find((t) => t.name === name);
}

/** Validates input with the tool's schema, then runs it. */
export async function callTool<T extends AgentTool>(tool: T, input: unknown, ctx: ToolContext) {
  const parsed = tool.input.parse(input);
  return (await tool.run(parsed, ctx)) as Awaited<ReturnType<T["run"]>>;
}

/**
 * Function declarations for a planner model (Gemini / OpenAI tool calling). Only read-only
 * tools are ever exposed; the test suite checks that nothing with a side effect is listed.
 */
export function toFunctionDeclarations() {
  return (AGENT_TOOLS as readonly AgentTool[])
    .filter((t) => t.sideEffect === "none")
    .map((t) => ({ name: t.name, description: t.description, parameters: z.toJSONSchema(t.input) }));
}
