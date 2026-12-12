import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { mobileProjectId, mutateStoredProject, NO_STORE, viewResponse } from "@/lib/mobile/projects";
import { addRequirement, deleteRequirement, updateRequirement } from "@/lib/projects/workspace-actions";

type Context = { params: Promise<{ id: string }> };

const ReqId = z.string().trim().min(1).max(100);
const Status = z.enum(["confirmed", "unclear", "missing"]);

/** Edits the scope the same way the web workspace does: add, change or remove a requirement. */
const BodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add"),
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2000).default(""),
  }),
  z.object({
    action: z.literal("update"),
    requirementId: ReqId,
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).optional(),
    status: Status.optional(),
  }),
  z.object({ action: z.literal("delete"), requirementId: ReqId }),
]);

export async function POST(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const id = await mobileProjectId(context);
    if (!id) return NextResponse.json({ error: "Invalid project id." }, { status: 400, headers: NO_STORE });
    const parsed = BodySchema.safeParse((await request.json().catch(() => null)) ?? {});
    if (!parsed.success) return NextResponse.json({ error: "Invalid request.", code: "INVALID_INPUT" }, { status: 400, headers: NO_STORE });
    const body = parsed.data;

    const result = await mutateStoredProject(guard.user.id, id, (project) => {
      if (!project.analysis) {
        return NextResponse.json({ error: "This project hasn't been analyzed yet." }, { status: 409, headers: NO_STORE });
      }
      if (body.action === "add") return addRequirement(project, { title: body.title, description: body.description });
      const exists = project.analysis.requirements.some((r) => r.id === body.requirementId);
      if (!exists) return NextResponse.json({ error: "That requirement isn't in this project any more." }, { status: 404, headers: NO_STORE });
      if (body.action === "delete") return deleteRequirement(project, body.requirementId);
      const patch = {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      };
      return Object.keys(patch).length ? updateRequirement(project, body.requirementId, patch) : null;
    });
    if (!result.ok) return result.response;
    return viewResponse(result.project, result.version);
  });
}
