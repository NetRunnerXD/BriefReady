import type { WorkspaceProject } from "@/types/project";
import { generateSRSMarkdown } from "@/lib/export/document-generator";
import { generateAITasksFromConfirmedRequirements } from "@/lib/analysis/intelligence";

/**
 * Builds the hand-off outputs once the client has signed off: the requirements document and
 * the build checklist. Ticket export to Jira or Linear is not part of the MVP.
 */
export function buildOutputs(project: WorkspaceProject): {
  project: WorkspaceProject;
  srsMarkdown: string;
  tasksAdded: number;
} {
  const added = generateAITasksFromConfirmedRequirements(project.analysis?.requirements ?? [], project.checklistTasks);
  const next = added.length ? { ...project, checklistTasks: [...project.checklistTasks, ...added] } : project;
  return { project: next, srsMarkdown: generateSRSMarkdown(next), tasksAdded: added.length };
}
