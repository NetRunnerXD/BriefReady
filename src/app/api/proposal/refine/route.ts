import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { generateJson } from "@/lib/analysis/gemini-client";
import { guardJsonRequest } from "@/lib/security/guard";
import { PROPOSAL_REFINE_SYSTEM_PROMPT } from "@/lib/proposal/ai-refine";

const ModuleInput = z.object({
  type: z.string().min(1).max(40).regex(/^[a-z_]+$/),
  title: z.string().min(1).max(120),
  estimatedHours: z.number().finite().nonnegative().max(10_000),
  clientWords: z.array(z.string().max(400)).max(6),
});

const RefineRequestSchema = z.object({
  projectTitle: z.string().min(1).max(300),
  modules: z.array(ModuleInput).min(1).max(30),
});

/**
 * Asks the AI model for a second opinion on module hours. Returns the raw reply; the browser
 * validates, clamps and shows it as suggestions the user can accept or dismiss.
 */
export async function POST(request: NextRequest) {
  const guard = await guardJsonRequest(request, { scope: "ai_tool", maxBytes: 64 * 1024 });
  if (!guard.ok) return guard.response;
  try {
    const parsed = RefineRequestSchema.safeParse(guard.body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request.", code: "INVALID_INPUT" }, { status: 400 });
    }
    const ai = await generateJson({
      systemPrompt: PROPOSAL_REFINE_SYSTEM_PROMPT,
      userPrompt: JSON.stringify(parsed.data),
      maxOutputTokens: 2048,
      timeoutMs: 30_000,
    });
    if (!ai.ok) {
      return NextResponse.json({ mode: "unavailable", reason: ai.reason }, { status: 200 });
    }
    return NextResponse.json({ mode: "ai", model: ai.model, reply: ai.data });
  } finally {
    await guard.release();
  }
}
