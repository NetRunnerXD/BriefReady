import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { z } from "zod";
import { deleteProject, getProject } from "@/lib/db/projects";
import { NO_STORE, mobileProjectId, mutateStoredProject, viewResponse } from "@/lib/mobile/projects";

type Context = { params: Promise<{ id: string }> };

/** One project as the Android app shows it. */
export async function GET(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request);
    if (guard.error) return guard.error;
    const id = await mobileProjectId(context);
    if (!id) return NextResponse.json({ error: "Invalid project id." }, { status: 400, headers: NO_STORE });
    const stored = await getProject(guard.user.id, id);
    if (!stored) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: NO_STORE });
    return viewResponse(stored.project, stored.version);
  });
}

const RenameSchema = z.object({ name: z.string().trim().min(1).max(120) });

/** Renames the project. */
export async function PATCH(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const id = await mobileProjectId(context);
    if (!id) return NextResponse.json({ error: "Invalid project id." }, { status: 400, headers: NO_STORE });
    const parsed = RenameSchema.safeParse((await request.json().catch(() => null)) ?? {});
    if (!parsed.success) return NextResponse.json({ error: "Give the project a name.", code: "INVALID_INPUT" }, { status: 400, headers: NO_STORE });
    const { name } = parsed.data;
    const result = await mutateStoredProject(guard.user.id, id, (project) => (project.name === name ? null : { ...project, name }));
    if (!result.ok) return result.response;
    return viewResponse(result.project, result.version);
  });
}

/** Deletes the project from the account, the same as deleting it on the web. */
export async function DELETE(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const id = await mobileProjectId(context);
    if (!id) return NextResponse.json({ error: "Invalid project id." }, { status: 400, headers: NO_STORE });
    const deleted = await deleteProject(guard.user.id, id);
    if (!deleted) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: NO_STORE });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  });
}
