import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { getProject } from "@/lib/db/projects";
import { generateGroundedEmailDraft } from "@/lib/email/generator";
import { mobileProjectId, mutateStoredProject, NO_STORE, viewResponse } from "@/lib/mobile/projects";
import { approveVersion, buildProposalVersion, createProposalState } from "@/lib/proposal/proposal";
import { normalizeSettings } from "@/lib/proposal/settings";
import { recordDecision } from "@/lib/projects/workspace-actions";
import type { BriefListItem, EditableProjectBrief } from "@/types/analysis";
import type { WorkspaceProject } from "@/types/project";

/*
 * The rest of the web workspace for the Android app: editing the brief, ticking the checklist,
 * recording decisions, drafting client emails and the proposal workflow. Each change goes
 * through the same helpers and history as the web, so both stay in step.
 */

type Context = { params: Promise<{ id: string }> };

const TEXT_FIELDS = ["projectTitle", "projectOverview", "confirmedTimeline", "acceptanceCriteria"] as const;
const LIST_FIELDS = [
  "confirmedObjectives",
  "confirmedDeliverables",
  "confirmedFeatures",
  "confirmedConstraints",
  "confirmedResponsibilities",
  "openDecisions",
  "scopeClarificationNotes",
] as const;

const Line = z.string().trim().min(1).max(1000);

const BodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("brief_text"), field: z.enum(TEXT_FIELDS), value: z.string().trim().max(5000) }),
  z.object({ action: z.literal("brief_list"), field: z.enum(LIST_FIELDS), items: z.array(Line).max(100) }),
  z.object({ action: z.literal("checklist"), taskId: z.string().min(1).max(100), completed: z.boolean() }),
  z.object({ action: z.literal("decision"), text: z.string().trim().min(1).max(500) }),
  z.object({
    action: z.literal("email_draft"),
    template: z.enum([
      "clarification_request",
      "follow_up_reminder",
      "confirmed_scope",
      "project_summary",
      "scope_approval",
      "meeting_request",
      "custom",
    ]),
    tone: z.enum(["professional", "friendly", "concise"]).default("professional"),
    modifier: z.enum(["normal", "shorten", "expand"]).default("normal"),
  }),
  z.object({
    action: z.literal("proposal_settings"),
    settings: z
      .object({
        businessName: z.string().trim().min(1).max(120),
        contactEmail: z.string().trim().max(200),
        contactPhone: z.string().trim().max(60),
        currency: z.string().trim().length(3).toUpperCase(),
        hourlyRate: z.number().positive().max(1_000_000),
        contingencyPercent: z.number().min(0).max(100),
        taxLabel: z.string().trim().max(30),
        taxPercent: z.number().min(0).max(100),
        hoursPerWeek: z.number().positive().max(168),
        paymentTermsReviewed: z.boolean(),
      })
      .partial(),
    briefConfirmedOutside: z.boolean().optional(),
  }),
  z.object({ action: z.literal("proposal_approve") }),
]);

function listItems(previous: BriefListItem[], items: string[]): BriefListItem[] {
  // Keep an item's id and origin when its text is unchanged, so evidence links survive edits.
  return items.map((text, i) => {
    const same = previous.find((p) => p.text === text);
    if (same) return same;
    const old = previous[i];
    return old
      ? { ...old, text, source: "user_edited" as const, originalText: old.originalText ?? old.text }
      : { id: `brief-${crypto.randomUUID().slice(0, 8)}`, text, source: "user_added" as const };
  });
}

function history(project: WorkspaceProject, label: string, entity: string, action: string, value: string | null): WorkspaceProject {
  return {
    ...project,
    changeHistory: [
      {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        actor: "Project Owner",
        entityType: entity,
        entityId: crypto.randomUUID(),
        entityLabel: label,
        action,
        previousValue: null,
        updatedValue: value,
        source: "user",
      } as unknown as WorkspaceProject["changeHistory"][number],
      ...project.changeHistory,
    ],
  };
}

export async function POST(request: NextRequest, context: Context) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const id = await mobileProjectId(context);
    if (!id) return NextResponse.json({ error: "Invalid project id." }, { status: 400, headers: NO_STORE });
    const parsed = BodySchema.safeParse((await request.json().catch(() => null)) ?? {});
    if (!parsed.success) return NextResponse.json({ error: "Invalid request.", code: "INVALID_INPUT" }, { status: 400, headers: NO_STORE });
    const body = parsed.data;

    // Drafting an email reads the project and changes nothing.
    if (body.action === "email_draft") {
      const stored = await getProject(guard.user.id, id);
      if (!stored) return NextResponse.json({ error: "Project not found." }, { status: 404, headers: NO_STORE });
      if (!stored.project.analysis || !stored.project.editableBrief) {
        return NextResponse.json({ error: "Analyze the request before drafting an email." }, { status: 409, headers: NO_STORE });
      }
      const draft = generateGroundedEmailDraft({
        template: body.template,
        tone: body.tone,
        modifier: body.modifier,
        analysis: stored.project.analysis,
        brief: stored.project.editableBrief,
      });
      return NextResponse.json({ draft }, { headers: NO_STORE });
    }

    let blocked: string[] | null = null;
    const result = await mutateStoredProject(guard.user.id, id, (project) => {
      switch (body.action) {
        case "brief_text":
        case "brief_list": {
          const brief = project.editableBrief;
          if (!brief) return NextResponse.json({ error: "This project has no brief yet." }, { status: 409, headers: NO_STORE });
          let next: EditableProjectBrief;
          if (body.action === "brief_text") {
            const field = brief[body.field];
            if (field.value === body.value) return null;
            next = { ...brief, [body.field]: { ...field, value: body.value, source: "user_edited" } };
          } else {
            next = { ...brief, [body.field]: listItems(brief[body.field], body.items) };
          }
          return history({ ...project, editableBrief: next }, "Project brief", "brief", "edited", null);
        }
        case "checklist": {
          const task = project.checklistTasks.find((t) => t.id === body.taskId);
          if (!task) return NextResponse.json({ error: "That task isn't on the checklist any more." }, { status: 404, headers: NO_STORE });
          if (task.completed === body.completed) return null;
          const tasks = project.checklistTasks.map((t) =>
            t.id === body.taskId ? { ...t, completed: body.completed, status: body.completed ? ("completed" as const) : ("todo" as const) } : t
          );
          return history({ ...project, checklistTasks: tasks }, task.title, "checklist_task", body.completed ? "completed" : "reopened", null);
        }
        case "decision":
          return recordDecision(project, body.text);
        case "proposal_settings": {
          const state = project.proposal ?? createProposalState();
          const patch = body.settings;
          const settings = normalizeSettings({
            ...state.settings,
            ...patch,
            ...(patch.businessName !== undefined ? { businessNameIsPlaceholder: false } : {}),
            ...(patch.hourlyRate !== undefined ? { hourlyRateIsPlaceholder: false } : {}),
          });
          return {
            ...project,
            proposal: {
              ...state,
              settings,
              ...(body.briefConfirmedOutside !== undefined ? { briefConfirmedOutside: body.briefConfirmedOutside } : {}),
            },
          };
        }
        case "proposal_approve": {
          // As on the web: approving builds a new version from today's scope and approves it.
          const state = project.proposal ?? createProposalState();
          const version = buildProposalVersion(project, state);
          const approved = approveVersion(project, { ...state, versions: [...state.versions, version] }, version.id);
          if (!approved.ok) {
            blocked = approved.blockers;
            return null;
          }
          return history({ ...project, proposal: approved.state }, `Proposal v${version.number}`, "proposal", "approved", null);
        }
      }
    });
    if (!result.ok) return result.response;
    if (blocked) {
      return NextResponse.json(
        { error: (blocked as string[])[0] ?? "This proposal isn't ready yet.", blockers: blocked, code: "NOT_READY" },
        { status: 409, headers: NO_STORE }
      );
    }
    return viewResponse(result.project, result.version);
  });
}
