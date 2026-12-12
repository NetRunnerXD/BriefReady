import type { EvidenceRef, ProjectSource } from "@/types/analysis";
import type { WorkspaceProject } from "@/types/project";
import { locateEvidence } from "./evidence-spans";

/** The original request is always source "request"; everything received later is in `project.sources`. */
export const REQUEST_SOURCE_ID = "request";

export function requestSource(project: Pick<WorkspaceProject, "requestText" | "createdAt">): ProjectSource {
  return {
    id: REQUEST_SOURCE_ID,
    kind: "request",
    label: "Original request",
    text: project.requestText,
    createdAt: project.createdAt,
  };
}

/** Every stored source, the request first. */
export function getProjectSources(project: Pick<WorkspaceProject, "requestText" | "createdAt" | "sources">): ProjectSource[] {
  return [requestSource(project), ...(project.sources ?? [])];
}

export function findSource(
  project: Pick<WorkspaceProject, "requestText" | "createdAt" | "sources">,
  sourceId: string
): ProjectSource | undefined {
  return getProjectSources(project).find((s) => s.id === sourceId);
}

/** A short, stable id for a piece of client text, so the same answer is stored once. */
export function sourceIdFor(kind: ProjectSource["kind"], key: string, text: string): string {
  let h = 0x811c9dc5;
  const input = `${key}\u0000${text}`;
  for (let i = 0; i < input.length; i++) h = Math.imul(h ^ input.charCodeAt(i), 0x01000193);
  return `${kind}:${key}:${(h >>> 0).toString(36)}`;
}

/** Adds a source unless one with the same id is already stored. Sources are never edited. */
export function addSource(project: WorkspaceProject, source: ProjectSource): WorkspaceProject {
  if (source.id === REQUEST_SOURCE_ID) return project;
  const existing = project.sources ?? [];
  if (existing.some((s) => s.id === source.id)) return project;
  return { ...project, sources: [...existing, source] };
}

/**
 * Builds a reference to `quote` inside `source`, or null when the quote isn't in it.
 * The stored quote is always the exact slice of the source, never the candidate as given.
 */
export function makeEvidenceRef(source: ProjectSource, quote: string | null | undefined): EvidenceRef | null {
  if (!quote) return null;
  const range = locateEvidence(source.text, quote);
  if (!range) return null;
  return { sourceId: source.id, start: range.start, end: range.end, quote: source.text.slice(range.start, range.end) };
}

/** True when the reference still points at exactly its quote in a stored source. */
export function verifyEvidenceRef(sources: ProjectSource[], ref: EvidenceRef): boolean {
  const source = sources.find((s) => s.id === ref.sourceId);
  if (!source) return false;
  if (!(ref.start >= 0 && ref.end <= source.text.length && ref.end > ref.start)) return false;
  return source.text.slice(ref.start, ref.end) === ref.quote;
}

export interface UnverifiedEvidence {
  requirementId: string;
  quote: string;
  sourceId: string;
}

/**
 * The quote-fidelity audit: every evidence string on a requirement must be an exact substring
 * of a stored source. Returns the ones that aren't (the bar is zero).
 */
export function findUnverifiedEvidence(project: WorkspaceProject): UnverifiedEvidence[] {
  const sources = getProjectSources(project);
  const bad: UnverifiedEvidence[] = [];
  for (const req of project.analysis?.requirements ?? []) {
    if (req.evidence && !project.requestText.includes(req.evidence)) {
      bad.push({ requirementId: req.id, quote: req.evidence, sourceId: REQUEST_SOURCE_ID });
    }
    for (const ref of req.evidenceRefs ?? []) {
      if (!verifyEvidenceRef(sources, ref)) bad.push({ requirementId: req.id, quote: ref.quote, sourceId: ref.sourceId });
    }
  }
  return bad;
}
