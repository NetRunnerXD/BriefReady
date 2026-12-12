import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { getAgentDeps } from "@/lib/agent/server";
import { commandRun, kickRun } from "@/lib/agent/runner";
import { agentError, ID, NO_STORE, readJson } from "@/lib/agent/http";
import { RunCommandSchema } from "@/types/agent";

type Context = { params: Promise<{ id: string }> };

export const maxDuration = 60;

export async function GET(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request);
    if (guard.error) return guard.error;
    const { id } = await context.params;
    if (!ID.test(id)) return NextResponse.json({ error: "Invalid run id." }, { status: 400 });
    const run = await getAgentDeps().store.getRun(guard.user.id, id);
    if (!run) return NextResponse.json({ error: "Agent run not found." }, { status: 404 });
    return NextResponse.json({ run }, { headers: NO_STORE });
  });
}

/** Pause, resume, cancel or change the autonomy level. Cancel is the per-run kill switch. */
export async function PATCH(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const { id } = await context.params;
    if (!ID.test(id)) return NextResponse.json({ error: "Invalid run id." }, { status: 400 });
    const body = await readJson(request, RunCommandSchema);
    if (!body.ok) return body.response;
    const deps = getAgentDeps();
    try {
      let run = await commandRun(deps, { userId: guard.user.id, runId: id, action: body.data.action, level: body.data.level });
      if (body.data.action === "resume") {
        await kickRun(deps, id, { maxSteps: 4, deadlineMs: 50_000 });
        run = (await deps.store.getRun(guard.user.id, id)) ?? run;
      }
      return NextResponse.json({ run }, { headers: NO_STORE });
    } catch (error) {
      return agentError(error);
    }
  });
}
