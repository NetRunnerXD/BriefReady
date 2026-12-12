import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { getAgentDeps } from "@/lib/agent/server";
import { ID, NO_STORE, readJson } from "@/lib/agent/http";
import { isLevelEnabled, normalizeEmail, resolvePolicy } from "@/lib/agent/policy";
import { AgentPolicySchema } from "@/types/agent";

const PutPolicySchema = AgentPolicySchema.extend({ projectId: z.string().regex(ID) });

export async function GET(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request);
    if (guard.error) return guard.error;
    const projectId = request.nextUrl.searchParams.get("projectId") ?? "";
    if (!ID.test(projectId)) return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
    const policy = resolvePolicy(await getAgentDeps().store.getPolicy(guard.user.id, projectId));
    return NextResponse.json({ policy }, { headers: NO_STORE });
  });
}

/** Saves the project's agent rules. Locked levels are refused. */
export async function PUT(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const body = await readJson(request, PutPolicySchema);
    if (!body.ok) return body.response;
    const { projectId, ...rules } = body.data;
    if (!isLevelEnabled(rules.level)) {
      return NextResponse.json({ error: "That autonomy level isn't available yet.", code: "LEVEL_LOCKED" }, { status: 400 });
    }
    const deps = getAgentDeps();
    if (!(await deps.projects.get(guard.user.id, projectId))) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }
    const policy = {
      ...rules,
      allowedRecipients: [...new Set(rules.allowedRecipients.map(normalizeEmail))],
      allowedDomains: [...new Set(rules.allowedDomains.map((d) => d.trim().toLowerCase().replace(/^@/, "")))],
      userId: guard.user.id,
      projectId,
      updatedAt: deps.now(),
    };
    await deps.store.putPolicy(policy);
    return NextResponse.json({ policy: resolvePolicy(policy) }, { headers: NO_STORE });
  });
}
