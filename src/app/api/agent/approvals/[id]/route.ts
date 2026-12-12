import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { getAgentDeps } from "@/lib/agent/server";
import { decideApproval, kickRun } from "@/lib/agent/runner";
import { agentError, ID, NO_STORE, publicApproval, readJson } from "@/lib/agent/http";
import { DecideApprovalSchema } from "@/types/agent";

type Context = { params: Promise<{ id: string }> };

export const maxDuration = 60;

/**
 * Approve or reject one step. Approving runs exactly what the approval shows (with the
 * owner's edits): the email goes out (or is logged in dry-run mode), or the updates are applied.
 */
export async function POST(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const { id } = await context.params;
    if (!ID.test(id)) return NextResponse.json({ error: "Invalid approval id." }, { status: 400 });
    const body = await readJson(request, DecideApprovalSchema);
    if (!body.ok) return body.response;
    const deps = getAgentDeps();
    try {
      const result = await decideApproval(deps, {
        userId: guard.user.id,
        approvalId: id,
        decision: body.data,
        actorName: guard.user.name || "Project owner",
      });
      if (result.run?.open) await kickRun(deps, result.run.id, { maxSteps: 3, deadlineMs: 20_000 });
      const run = result.run ? await deps.store.getRun(guard.user.id, result.run.id) : null;
      return NextResponse.json(
        { approval: publicApproval(result.approval), run, mode: result.mode, reviewUrl: result.reviewUrl },
        { headers: NO_STORE }
      );
    } catch (error) {
      return agentError(error);
    }
  });
}
