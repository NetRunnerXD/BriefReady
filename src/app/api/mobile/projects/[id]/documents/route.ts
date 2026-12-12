import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { getProject } from "@/lib/db/projects";
import { toMobileDocuments } from "@/lib/mobile/documents";
import { NO_STORE, mobileProjectId } from "@/lib/mobile/projects";

type Context = { params: Promise<{ id: string }> };

/** The brief, spec, checklist, proposal estimate and history, as the Android app shows them. */
export async function GET(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request);
    if (guard.error) return guard.error;
    const id = await mobileProjectId(context);
    if (!id) return NextResponse.json({ error: "Invalid project id." }, { status: 400, headers: NO_STORE });
    const stored = await getProject(guard.user.id, id);
    if (!stored) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: NO_STORE });
    return NextResponse.json(toMobileDocuments(stored.project), { headers: NO_STORE });
  });
}
