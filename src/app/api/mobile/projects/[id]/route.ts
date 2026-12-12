import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { getProject } from "@/lib/db/projects";
import { NO_STORE, mobileProjectId, viewResponse } from "@/lib/mobile/projects";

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
