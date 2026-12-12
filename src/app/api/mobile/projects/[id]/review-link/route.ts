import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { getProject } from "@/lib/db/projects";
import { mobileProjectId, mutateStoredProject, NO_STORE, viewResponse } from "@/lib/mobile/projects";
import { projectDisplayName } from "@/lib/projects/display-name";
import { getClientIpHash, getRateLimiterStore } from "@/lib/security/rate-limiter";
import { createOrUpdateShare } from "@/lib/share/create";
import { buildSharePayload } from "@/lib/share/payload";
import { CreateShareSchema } from "@/lib/share/schema";

type Context = { params: Promise<{ id: string }> };

/**
 * Creates the client review link for a project, or refreshes the existing one with the
 * project's current requirements and questions. The client's earlier answers are kept.
 * Nothing is sent to the client: the app hands the link to the user to send themselves.
 */
export async function POST(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const id = await mobileProjectId(context);
    if (!id) return NextResponse.json({ error: "Invalid project id." }, { status: 400, headers: NO_STORE });

    const stored = await getProject(guard.user.id, id);
    if (!stored) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: NO_STORE });
    const project = stored.project;
    if (!project.analysis) {
      return NextResponse.json({ error: "Analyze the client's request before sharing it.", code: "NOT_ANALYZED" }, { status: 409, headers: NO_STORE });
    }

    const parsed = CreateShareSchema.safeParse({
      projectId: project.id,
      projectName: projectDisplayName(project),
      projectDescription: (project.description ?? "").slice(0, 2000),
      // Re-sharing after changes starts a new round of review.
      status: project.status === "changes_requested" ? "awaiting_review" : project.status,
      ...buildSharePayload(project),
      existingToken: project.shareToken,
      ownerKey: project.shareOwnerKey,
    });
    if (!parsed.success) {
      return NextResponse.json({ error: "This project is too large to share as one review link.", code: "INVALID_INPUT" }, { status: 400, headers: NO_STORE });
    }

    const store = getRateLimiterStore();
    const ipHash = getClientIpHash(request);
    const rl = await store.checkAndAcquire(ipHash, "share_write");
    if (!rl.allowed) {
      return NextResponse.json(
        { error: rl.message ?? "Too many requests. Please try again shortly.", code: "RATE_LIMIT_EXCEEDED", retryAfter: rl.retryAfterSeconds },
        { status: rl.reason === "store_error" ? 503 : 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }
    try {
      const share = await createOrUpdateShare(parsed.data, guard.user.id);
      if (!share.ok) return NextResponse.json({ error: share.error, code: share.code }, { status: share.status, headers: NO_STORE });

      const result = await mutateStoredProject(guard.user.id, id, (p) => ({
        ...p,
        shareToken: share.token,
        shareOwnerKey: share.ownerKey,
        // A new share starts a new round of review (same as the web workspace).
        status: p.status === "draft" || p.status === "changes_requested" ? "awaiting_review" : p.status,
        clientReview: p.clientReview ? { ...p.clientReview, overallChangesHandled: true } : p.clientReview,
      }));
      if (!result.ok) return result.response;
      return viewResponse(result.project, result.version, { expiresAt: share.expiresAt });
    } finally {
      await store.releaseConcurrency(ipHash, "share_write");
    }
  });
}
