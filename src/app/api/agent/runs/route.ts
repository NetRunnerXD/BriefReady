import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { agentSendRoute, getAgentDeps } from "@/lib/agent/server";
import { GMAIL_SESSION_COOKIE, openGmailSession } from "@/lib/email/gmail-session";
import { getGmailConnection, saveGmailConnection } from "@/lib/db/gmail";
import { kickRun, PAUSE_REASONS, startRun } from "@/lib/agent/runner";
import { agentError, ID, NO_STORE, publicApproval, readJson } from "@/lib/agent/http";
import { isAgentEnabled } from "@/lib/agent/budget";
import { resolvePolicy } from "@/lib/agent/policy";
import { StartRunSchema } from "@/types/agent";

// Starting a run can include the first analysis, which may take a while.
export const maxDuration = 60;

const CHECK_MIN_MS = 15_000;

/**
 * The agent's state for one project: its open run (or latest), pending approvals and policy.
 * While the owner's workspace is open this also runs any step that is due, so the agent moves
 * on even where no background tick is set up.
 */
export async function GET(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request);
    if (guard.error) return guard.error;
    const params = request.nextUrl.searchParams;
    if (params.get("open") === "1" && !params.has("projectId")) {
      // The projects the agent is watching, so the workspace leaves their review link to the agent.
      const runs = await getAgentDeps().store.listRuns(guard.user.id, { open: true, limit: 200 });
      // Only runs actually watching the link count; a paused run or one waiting on the owner doesn't.
      const watching = runs.filter((r) => r.state === "waiting_on_client" && r.status !== "paused");
      return NextResponse.json({ projectIds: watching.map((r) => r.projectId) }, { headers: NO_STORE });
    }
    const projectId = params.get("projectId") ?? "";
    if (!ID.test(projectId)) return NextResponse.json({ error: "Invalid project id." }, { status: 400 });

    const deps = getAgentDeps();
    const userId = guard.user.id;
    let open = await deps.store.findOpenRun(userId, projectId);
    // "Check now": bring the next look at the review link forward, at most once per CHECK_MIN_MS.
    if (open && params.get("check") === "1" && open.state === "waiting_on_client" && open.nextRunAt && open.nextRunAt > deps.now()) {
      const lastPolled = open.facts.lastPolledAt ? Date.parse(open.facts.lastPolledAt) : 0;
      if (Date.parse(deps.now()) - lastPolled >= CHECK_MIN_MS) {
        open = (await deps.store.saveRun({ ...open, nextRunAt: deps.now() }, open.version)) ?? open;
      }
    }
    if (open && (params.get("kick") === "1" || params.get("check") === "1") && open.nextRunAt && open.nextRunAt <= deps.now()) {
      await kickRun(deps, open.id, { maxSteps: 3, deadlineMs: 15_000 });
      open = await deps.store.findOpenRun(userId, projectId);
    }
    const [latest] = open ? [open] : await deps.store.listRuns(userId, { projectId, limit: 1 });
    const approvals = await deps.store.listApprovals(userId, { projectId, status: "pending" });
    const policy = resolvePolicy(await deps.store.getPolicy(userId, projectId));
    // A connection this browser holds from before the server kept one: keep it, so the agent can send from it.
    const held = openGmailSession(request.cookies.get(GMAIL_SESSION_COOKIE)?.value, userId);
    if (held && !(await getGmailConnection(userId))) await saveGmailConnection(held);
    const sendFrom = await agentSendRoute(userId);
    return NextResponse.json(
      {
        enabled: isAgentEnabled(),
        sendMode: sendFrom ? "live" : "dry_run",
        sendFrom,
        run: latest ?? null,
        pauseMessage: latest?.facts.pauseReason ? PAUSE_REASONS[latest.facts.pauseReason] ?? null : null,
        approvals: approvals.map(publicApproval),
        policy,
      },
      { headers: NO_STORE }
    );
  });
}

/** Starts the agent on a project saved to the account. */
export async function POST(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const body = await readJson(request, StartRunSchema);
    if (!body.ok) return body.response;
    const deps = getAgentDeps();
    try {
      const run = await startRun(deps, {
        userId: guard.user.id,
        owner: { name: guard.user.name, email: guard.user.email },
        projectId: body.data.projectId,
        level: body.data.level,
      });
      await kickRun(deps, run.id, { maxSteps: 4, deadlineMs: 50_000 });
      const latest = await deps.store.getRun(guard.user.id, run.id);
      return NextResponse.json({ run: latest }, { status: 201, headers: NO_STORE });
    } catch (error) {
      return agentError(error);
    }
  });
}
