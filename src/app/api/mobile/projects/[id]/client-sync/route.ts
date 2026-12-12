import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { getProject } from "@/lib/db/projects";
import { mobileProjectId, mutateStoredProject, NO_STORE, viewResponse } from "@/lib/mobile/projects";
import { mergeClientReview } from "@/lib/projects/client-review";
import { getShareRecord } from "@/lib/share/store";

type Context = { params: Promise<{ id: string }> };

/**
 * Checks the project's review link for client answers, approvals, change requests and
 * comments, and folds anything new into the project, the same way the web workspace does.
 * The user's own answers are never overwritten; differing client answers wait for a pick.
 */
export async function POST(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const id = await mobileProjectId(context);
    if (!id) return NextResponse.json({ error: "Invalid project id." }, { status: 400, headers: NO_STORE });

    const stored = await getProject(guard.user.id, id);
    if (!stored) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: NO_STORE });
    const token = stored.project.shareToken;
    if (!token) {
      return viewResponse(stored.project, stored.version, { sync: { linkStatus: "none", changed: false } });
    }

    const record = await getShareRecord(token);
    if (!record || record.payload.projectId !== stored.project.id) {
      return viewResponse(stored.project, stored.version, { sync: { linkStatus: "expired", changed: false } });
    }
    const payload = record.payload;
    const expiresAt = record.expiresAt.toISOString();

    if (stored.project.clientReview?.clientUpdatedAt === payload.clientUpdatedAt) {
      return viewResponse(stored.project, stored.version, { sync: { linkStatus: "active", changed: false, expiresAt } });
    }

    let summary = { answersAdded: 0, answersConflicting: 0, newChangeRequests: 0, newComments: 0, becameApproved: false, becameChangesRequested: false };
    const result = await mutateStoredProject(guard.user.id, id, (project) => {
      if (project.shareToken !== token) return null;
      const merged = mergeClientReview(project, payload);
      summary = {
        answersAdded: merged.answersAdded,
        answersConflicting: merged.answersConflicting,
        newChangeRequests: merged.newChangeRequests.length,
        newComments: merged.newComments.length,
        becameApproved: merged.becameApproved,
        becameChangesRequested: merged.becameChangesRequested,
      };
      return merged.project;
    });
    if (!result.ok) return result.response;
    return viewResponse(result.project, result.version, { sync: { linkStatus: "active", changed: true, expiresAt, ...summary } });
  });
}
