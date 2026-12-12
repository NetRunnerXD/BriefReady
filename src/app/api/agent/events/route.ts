import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { getAgentDeps } from "@/lib/agent/server";
import { ID, NO_STORE } from "@/lib/agent/http";
import { eventsToCsv } from "@/lib/agent/audit";

/** The activity timeline, or with format=csv the audit log export for a project. */
export async function GET(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request);
    if (guard.error) return guard.error;
    const params = request.nextUrl.searchParams;
    const projectId = params.get("projectId") ?? undefined;
    const runId = params.get("runId") ?? undefined;
    if ((projectId && !ID.test(projectId)) || (runId && !ID.test(runId))) {
      return NextResponse.json({ error: "Invalid id." }, { status: 400 });
    }
    if (!projectId && !runId) return NextResponse.json({ error: "Give a projectId or runId." }, { status: 400 });
    const csv = params.get("format") === "csv";
    const events = await getAgentDeps().store.listEvents(guard.user.id, { projectId, runId, limit: csv ? 1000 : 200 });
    if (csv) {
      return new NextResponse(eventsToCsv(events), {
        headers: {
          ...NO_STORE,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="briefready-agent-log-${projectId ?? runId}.csv"`,
        },
      });
    }
    return NextResponse.json({ events }, { headers: NO_STORE });
  });
}
