import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { getAgentDeps } from "@/lib/agent/server";
import { ID, NO_STORE, publicApproval } from "@/lib/agent/http";
import type { ApprovalStatus } from "@/types/agent";

const STATUSES: ApprovalStatus[] = ["pending", "approved", "rejected", "expired", "superseded"];

/** The approval inbox: pending by default, across projects or for one. */
export async function GET(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request);
    if (guard.error) return guard.error;
    const projectId = request.nextUrl.searchParams.get("projectId") ?? undefined;
    if (projectId && !ID.test(projectId)) return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
    const status = (request.nextUrl.searchParams.get("status") ?? "pending") as ApprovalStatus;
    if (!STATUSES.includes(status)) return NextResponse.json({ error: "Invalid status." }, { status: 400 });
    const approvals = await getAgentDeps().store.listApprovals(guard.user.id, { projectId, status, limit: 100 });
    return NextResponse.json({ approvals: approvals.map(publicApproval) }, { headers: NO_STORE });
  });
}
