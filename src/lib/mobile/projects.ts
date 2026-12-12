import "server-only";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { getProject, putProject } from "@/lib/db/projects";
import { createEmptyProject, hydrateProjectFromAnalysis } from "@/lib/projects/store";
import { siteUrl } from "@/lib/site-url";
import type { AnalysisResult } from "@/types/analysis";
import type { WorkspaceProject } from "@/types/project";
import { toMobileView } from "./view";

export const NO_STORE = { "Cache-Control": "no-store" } as const;
const PROJECT_ID = /^[\w-]{1,100}$/;

export async function mobileProjectId(context: { params: Promise<{ id: string }> }): Promise<string | null> {
  const { id } = await context.params;
  return PROJECT_ID.test(id) ? id : null;
}

/** A new project built the same way the web workspace builds one after an analysis. */
export function newProjectFromAnalysis(result: AnalysisResult, name?: string): WorkspaceProject {
  const now = new Date().toISOString();
  // createEmptyProject gives fixed ids and dates on the server, so set real ones here.
  const empty = createEmptyProject();
  const base: WorkspaceProject = {
    ...empty,
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    lastAccessedAt: now,
    changeHistory: empty.changeHistory.map((h) => ({ ...h, id: crypto.randomUUID(), timestamp: now, updatedValue: "Project created from the Android app" })),
  };
  const hydrated = hydrateProjectFromAnalysis(base, result, "Analysis Engine");
  const chosen = name?.trim();
  return { ...hydrated, name: chosen || hydrated.name, updatedAt: now };
}

export type MutateResult =
  | { ok: true; project: WorkspaceProject; version: number }
  | { ok: false; response: Response };

/**
 * Reads the stored project, applies `change` and writes it back with the version check the
 * web sync uses. If the web saved in between, it re-reads and applies the change again, so
 * neither side's edit is lost. `change` returns null when there is nothing to write.
 */
export async function mutateStoredProject(
  userId: string,
  projectId: string,
  change: (project: WorkspaceProject) => WorkspaceProject | null | Response
): Promise<MutateResult> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const stored = await getProject(userId, projectId);
    if (!stored) return { ok: false, response: NextResponse.json({ error: "Project not found." }, { status: 404, headers: NO_STORE }) };
    const next = change(stored.project);
    if (next instanceof Response) return { ok: false, response: next };
    if (!next) return { ok: true, project: stored.project, version: stored.version };
    const updated: WorkspaceProject = { ...next, updatedAt: new Date().toISOString() };
    const result = await putProject(userId, updated, stored.version);
    if (result.ok) return { ok: true, project: updated, version: result.version };
  }
  return {
    ok: false,
    response: NextResponse.json(
      { error: "This project is being changed somewhere else. Try again.", code: "CONFLICT" },
      { status: 409, headers: NO_STORE }
    ),
  };
}

export function viewResponse(project: WorkspaceProject, version: number, extra: Record<string, unknown> = {}): Response {
  return NextResponse.json({ project: toMobileView(project, version, siteUrl()), ...extra }, { headers: NO_STORE });
}
