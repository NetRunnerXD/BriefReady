import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { analyzeProjectRequest } from "@/lib/analysis/analyzer";
import { detectNonProjectInput } from "@/lib/analysis/input-quality";
import { listProjectDigests, putProject } from "@/lib/db/projects";
import { NO_STORE, newProjectFromAnalysis, viewResponse } from "@/lib/mobile/projects";
import { toMobileSummary } from "@/lib/mobile/view";
import { AnalyzeRequestSchema } from "@/lib/schemas/analysis";
import { getSecOpsConfig } from "@/lib/security/config";
import { getClientIpHash, getRateLimiterStore } from "@/lib/security/rate-limiter";

/** The signed-in user's projects, newest first, with the counts and client status the app's list shows. */
export async function GET(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request);
    if (guard.error) return guard.error;
    const projects = await listProjectDigests(guard.user.id);
    return NextResponse.json({ projects: projects.map(toMobileSummary) }, { headers: NO_STORE });
  });
}

const CreateSchema = AnalyzeRequestSchema.extend({
  /** A name the user typed; the analysis names the project otherwise. */
  name: z.string().trim().max(200).optional(),
});

/**
 * Analyzes a client request and saves it as a new project in the account, in one step.
 * Uses the same input checks and rate limit as POST /api/analyze.
 */
export async function POST(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;

    const maxBytes = getSecOpsConfig().maxRequestBytes;
    if (Number(request.headers.get("content-length") ?? 0) > maxBytes) {
      return NextResponse.json({ error: "The request is too large. Shorten the client's message and try again.", code: "PAYLOAD_TOO_LARGE" }, { status: 413 });
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > maxBytes) {
      return NextResponse.json({ error: "The request is too large. Shorten the client's message and try again.", code: "PAYLOAD_TOO_LARGE" }, { status: 413 });
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "Invalid JSON body.", code: "INVALID_JSON" }, { status: 400 });
    }
    const parsed = CreateSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const message = issue?.code === "custom" ? issue.message : "Paste the client's message and try again.";
      return NextResponse.json({ error: message, code: "INVALID_INPUT" }, { status: 400 });
    }
    const notARequest = detectNonProjectInput(parsed.data.requestText);
    if (notARequest) return NextResponse.json({ error: notARequest, code: "NOT_A_REQUEST" }, { status: 422 });

    const store = getRateLimiterStore();
    const ipHash = getClientIpHash(request);
    const rl = await store.checkAndAcquire(ipHash);
    if (!rl.allowed) {
      await store.recordMetric("rejected");
      return NextResponse.json(
        {
          error: rl.message ?? "Too many analysis requests. Please try again shortly.",
          code: rl.reason === "store_error" ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMIT_EXCEEDED",
          retryAfter: rl.retryAfterSeconds,
        },
        { status: rl.reason === "store_error" ? 503 : 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }
    try {
      const result = await analyzeProjectRequest(parsed.data.requestText);
      const project = newProjectFromAnalysis(result, parsed.data.name);
      const saved = await putProject(guard.user.id, project, 0);
      if (!saved.ok) return NextResponse.json({ error: "Couldn't save the project. Try again.", code: "CONFLICT" }, { status: 409 });
      return viewResponse(project, saved.version);
    } finally {
      await store.releaseConcurrency(ipHash);
    }
  });
}
