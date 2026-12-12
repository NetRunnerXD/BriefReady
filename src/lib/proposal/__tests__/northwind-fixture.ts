import { runFallbackAnalysis } from "@/lib/analysis/fallback-analyzer";
import { enrichAnalysis } from "@/lib/analysis/enrich";
import { createEmptyProject, hydrateProjectFromAnalysis } from "@/lib/projects/store";
import { answerQuestion } from "@/lib/projects/workspace-actions";
import { SAMPLE_NORTHWIND_REQUEST } from "@/lib/sample-request";
import type { WorkspaceProject } from "@/types/project";

/** Client answers for the Northwind sample, as Dana would give them on the review link. */
export const NORTHWIND_ANSWERS: Record<string, string> = {
  "q-missing-1": "Launch by 15 March 2027, with design approval by 31 January 2027.",
  "q-missing-2": "About 12 pages: home, 6 service pages, about, careers, contact, blog and the portal login page.",
  "q-missing-4": "We'll provide all the text; our marketing team writes it.",
  "q-missing-3": "We already have our domain and AWS hosting; you handle the deployment.",
  "q-missing-5": "Pages load in under 2 seconds on mobile, quote requests reach HubSpot, and customers can log in and track shipments.",
  "q-missing-6": "Around ₹8 to 10 lakh for this phase.",
  "q-amb-1": "Clean and corporate, like flexport.com and maersk.com, using our brand colours.",
  "q-amb-3": "Shippers and freight managers. Customers log in to the portal to track shipments and download invoices, and the quote form should send leads to HubSpot. Follow WCAG 2.1 AA.",
};

/** Applies a client answer the way the workspace does when the user approves the proposed update. */
export function answerAndApply(project: WorkspaceProject, questionId: string, answer: string, by: "client" | "user" = "client"): WorkspaceProject {
  let p = answerQuestion(project, questionId, answer);
  const st = p.questionStates[questionId];
  if (!st?.proposedUpdate || !p.analysis) return p;
  const proposal = st.proposedUpdate;
  const requirements = p.analysis.requirements.map((r) =>
    r.id === proposal.targetRequirementId
      ? { ...r, description: proposal.proposedDescription, status: proposal.proposedStatus, reason: proposal.rationale }
      : r
  );
  p = {
    ...p,
    analysis: { ...p.analysis, requirements },
    questionStates: {
      ...p.questionStates,
      [questionId]: { ...st, ...(by === "client" ? { answeredBy: "client" as const } : {}), proposedUpdate: { ...proposal, status: "approved" } },
    },
  };
  return p;
}

/** The Northwind sample analyzed offline, every question answered by the client, and the brief signed off. */
export function confirmedNorthwind(): WorkspaceProject {
  const analysis = enrichAnalysis(runFallbackAnalysis(SAMPLE_NORTHWIND_REQUEST));
  let p = hydrateProjectFromAnalysis(createEmptyProject("Northwind"), analysis, "test");
  for (const [qid, answer] of Object.entries(NORTHWIND_ANSWERS)) {
    if (!p.analysis?.clarificationQuestions.some((q) => q.id === qid)) throw new Error(`Northwind sample has no question ${qid}`);
    p = answerAndApply(p, qid, answer);
  }
  return { ...p, status: "approved" };
}
