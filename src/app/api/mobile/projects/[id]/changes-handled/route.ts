import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { mobileProjectId, mutateStoredProject, NO_STORE, viewResponse } from "@/lib/mobile/projects";
import { markAllChangesHandled, markChangeHandled } from "@/lib/projects/client-review";

type Context = { params: Promise<{ id: string }> };

/** Marks one client change request as dealt with, or all of them when no requirement is named. */
const BodySchema = z.object({ requirementId: z.string().trim().min(1).max(100).optional() });

export async function POST(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const id = await mobileProjectId(context);
    if (!id) return NextResponse.json({ error: "Invalid project id." }, { status: 400, headers: NO_STORE });
    const parsed = BodySchema.safeParse((await request.json().catch(() => null)) ?? {});
    if (!parsed.success) return NextResponse.json({ error: "Invalid request.", code: "INVALID_INPUT" }, { status: 400, headers: NO_STORE });
    const { requirementId } = parsed.data;

    const result = await mutateStoredProject(guard.user.id, id, (project) =>
      requirementId ? markChangeHandled(project, requirementId) : markAllChangesHandled(project)
    );
    if (!result.ok) return result.response;
    return viewResponse(result.project, result.version);
  });
}
