import { AnalysisResult } from "@/types/analysis";
import { ANALYSIS_SYSTEM_PROMPT, buildAnalysisUserPrompt } from "./prompt";
import { validateAndBuildAnalysisResult } from "./validator";
import { runFallbackAnalysis } from "./fallback-analyzer";
import { getSecOpsConfig } from "@/lib/security/config";
import { getRateLimiterStore } from "@/lib/security/rate-limiter";
import { generateJson, type AiFailureCode, type AiUsage } from "./gemini-client";
import { detectInstructionLikeText, detectNonProjectInput } from "./input-quality";

// The richer analysis returns several thousand tokens of JSON; give each attempt time to finish.
const ANALYSIS_TIMEOUT_MS = 45_000;

function fallbackMessage(code: AiFailureCode, reason: string): string {
  const tail =
    code === "disabled" || code === "no_key"
      ? "Showing the offline (rule-based) analysis."
      : "Showing the offline (rule-based) analysis. You can re-run it with AI later.";
  return `${reason} ${tail}`;
}

export async function analyzeProjectRequest(requestText: string): Promise<AnalysisResult> {
  return (await analyzeProjectRequestDetailed(requestText)).result;
}

/** The analysis plus what it cost: the provider's token counts when it reports them. Used by the agent's audit log. */
export async function analyzeProjectRequestDetailed(
  requestText: string
): Promise<{ result: AnalysisResult; usage?: AiUsage; prompt: { system: string; user: string } }> {
  const prompt = { system: ANALYSIS_SYSTEM_PROMPT, user: buildAnalysisUserPrompt(requestText) };
  const { result, usage } = await runAnalysis(requestText, prompt);
  const warning = detectInstructionLikeText(requestText);
  return {
    result: warning ? { ...result, inputWarnings: [...(result.inputWarnings ?? []), warning] } : result,
    usage,
    prompt,
  };
}

async function runAnalysis(
  requestText: string,
  prompt: { system: string; user: string }
): Promise<{ result: AnalysisResult; usage?: AiUsage }> {
  const store = getRateLimiterStore();

  // Gibberish or a non-request never reaches the paid model.
  const quality = detectNonProjectInput(requestText);
  if (quality) {
    await store.recordMetric("fallback");
    return { result: { ...runFallbackAnalysis(requestText, quality), fallbackCode: "not_a_request" } };
  }

  if (!getSecOpsConfig().aiEnabled) {
    await store.recordMetric("fallback");
    return {
      result: {
        ...runFallbackAnalysis(requestText, fallbackMessage("disabled", "AI is switched off on this server (AI_ENABLED=false).")),
        fallbackCode: "disabled",
      },
    };
  }

  const result = await generateJson({
    systemPrompt: prompt.system,
    userPrompt: prompt.user,
    maxOutputTokens: getSecOpsConfig().aiAnalysisMaxOutputTokens,
    temperature: 0.1,
    timeoutMs: ANALYSIS_TIMEOUT_MS,
  });

  if (result.ok) {
    try {
      const label = result.provider === "gemini" ? `Google Gemini (${result.model})` : `OpenAI (${result.model})`;
      return {
        result: {
          ...validateAndBuildAnalysisResult(result.data, requestText, {
            analysisMode: "ai",
            providerLabel: label,
          }),
          model: result.model,
        },
        usage: result.usage,
      };
    } catch {
      await store.refundAiBudget();
      await store.recordMetric("fallback");
      return {
        result: {
          ...runFallbackAnalysis(
            requestText,
            fallbackMessage("bad_response", "The AI reply did not match the expected format.")
          ),
          fallbackCode: "bad_response",
        },
        usage: result.usage,
      };
    }
  }

  await store.recordMetric("fallback");
  console.warn(`[BriefReady] AI analysis unavailable (${result.code}${result.status ? ` ${result.status}` : ""}); using fallback.`);
  return { result: { ...runFallbackAnalysis(requestText, fallbackMessage(result.code, result.reason)), fallbackCode: result.code } };
}
