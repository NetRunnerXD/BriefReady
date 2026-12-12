import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { mobileProjectId, mutateStoredProject, NO_STORE, viewResponse } from "@/lib/mobile/projects";
import { acceptClientAnswer, keepOwnAnswer } from "@/lib/projects/client-review";
import { answerQuestion } from "@/lib/projects/workspace-actions";

type Context = { params: Promise<{ id: string }> };

const questionId = z.string().trim().min(1).max(100);
const BodySchema = z.union([
  // Record an answer (the user's, or one the client gave by phone or chat).
  z.object({ questionId, answer: z.string().trim().min(1, "Type an answer first.").max(4000) }),
  // The client answered differently from the user: keep one of the two.
  z.object({ questionId, use: z.enum(["client", "own"]) }),
]);

export async function POST(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const id = await mobileProjectId(context);
    if (!id) return NextResponse.json({ error: "Invalid project id." }, { status: 400, headers: NO_STORE });

    const body = await request.json().catch(() => null);
    const parsed = BodySchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return NextResponse.json({ error: issue?.code === "too_small" ? issue.message : "Invalid answer.", code: "INVALID_INPUT" }, { status: 400, headers: NO_STORE });
    }
    const input = parsed.data;

    const result = await mutateStoredProject(guard.user.id, id, (project) => {
      if (!project.analysis?.clarificationQuestions.some((q) => q.id === input.questionId)) {
        return NextResponse.json({ error: "That question is no longer in this project. Refresh and try again.", code: "QUESTION_NOT_FOUND" }, { status: 404, headers: NO_STORE });
      }
      if ("answer" in input) return answerQuestion(project, input.questionId, input.answer, "user");
      return input.use === "client" ? acceptClientAnswer(project, input.questionId) : keepOwnAnswer(project, input.questionId);
    });
    if (!result.ok) return result.response;
    return viewResponse(result.project, result.version);
  });
}
