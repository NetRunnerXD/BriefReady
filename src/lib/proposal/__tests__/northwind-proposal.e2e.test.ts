import { describe, expect, it } from "vitest";
import { answerAndApply, confirmedNorthwind } from "./northwind-fixture";
import { approveVersion, buildProposalVersion, createProposalState, proposalReadiness } from "@/lib/proposal/proposal";
import { decideChangeOrder, draftChangeOrder, effectiveBaseline, scopeChangeSignals, upsertChangeOrder } from "@/lib/proposal/change-orders";
import { changeOrderMarkdown, clientProposalMarkdown, internalEstimateMarkdown, proposalHtml } from "@/lib/proposal/document";
import type { WorkspaceProject } from "@/types/project";
import type { ProposalState } from "@/types/proposal";

const NOW = new Date("2026-12-11T09:00:00Z");

function addClientQuestion(project: WorkspaceProject, id: string, question: string): WorkspaceProject {
  return {
    ...project,
    analysis: {
      ...project.analysis!,
      clarificationQuestions: [
        ...project.analysis!.clarificationQuestions,
        { id, question, priority: "medium", impactArea: "Scope & Effort", whyItMatters: "Changes the scope.", sourceType: "missing", relatedRequirementIds: [] },
      ],
    },
  };
}

describe("Northwind sample, end to end", () => {
  it("goes from a signed-off brief to an approved proposal and a priced change order", () => {
    const project = confirmedNorthwind();

    // 1. Build with placeholder settings: estimate works, approval is blocked.
    let state: ProposalState = createProposalState();
    const draft = buildProposalVersion(project, state, NOW, "v1");
    expect(draft.preliminary).toBe(false);
    const types = draft.modules.map((m) => m.type);
    expect(types).toEqual(
      expect.arrayContaining(["design", "pages", "portal", "leads", "crm_integration", "migration", "accessibility", "hosting", "project_management", "qa", "launch"])
    );
    // Analyzer boilerplate ("confirm the exact integration scope") must not add an integration module.
    expect(types).not.toContain("integration");
    expect(draft.modules.find((m) => m.type === "pages")!.hoursExpected).toBe(8 + 5 * 12);
    expect(draft.timeline.clientDeadline?.text).toContain("15 March 2027");
    expect(draft.budgetCheck).toMatchObject({ min: 800000, max: 1000000, status: "within" });
    state = { ...state, versions: [draft] };
    const blocked = approveVersion(project, state, "v1", NOW);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.blockers.join(" ")).toMatch(/hourly rate/i);
    expect(() => clientProposalMarkdown(project, draft)).toThrow(/Approve/);

    // 2. The user sets their own rate, name and terms, rebuilds and approves.
    state = createProposalState({
      businessName: "Example Studio",
      hourlyRate: 2000,
      paymentTermsReviewed: true,
      accentColor: "#0f766e",
    });
    const v1 = buildProposalVersion(project, state, NOW, "v1");
    state = { ...state, versions: [v1] };
    expect(proposalReadiness(project, state, v1).blockers).toEqual([]);
    const approved = approveVersion(project, state, "v1", NOW);
    expect(approved.ok).toBe(true);
    if (!approved.ok) return;
    state = approved.state;
    const baseline = state.versions[0];

    // Every priced scope line traces to a verified client quote.
    for (const section of baseline.parts.scope) {
      for (const line of section.lines) expect(line.evidence.some((e) => e.verified)).toBe(true);
    }
    expect(baseline.payments.reduce((a, p) => a + p.amount, 0)).toBe(baseline.totals.total);

    const clientCopy = clientProposalMarkdown(project, baseline);
    expect(clientCopy).toContain("Example Studio");
    expect(clientCopy).toContain("Customers log in to the portal to track shipments and download invoices.");
    // Internal-only details stay out of the client copy.
    expect(clientCopy).not.toMatch(/budget|PLACEHOLDER|range|Held back/i);
    expect(internalEstimateMarkdown(project, baseline)).toMatch(/Budget check/);
    const html = proposalHtml(clientCopy, baseline.settings, "Proposal");
    expect(html).toContain("#0f766e");
    expect(html).not.toContain("<script");

    // 3. The client adds Hindi and drops the blog. Both reach the brief as applied answers.
    let changed = addClientQuestion(project, "q-lang", "Should the site be available in more than one language?");
    changed = answerAndApply(changed, "q-lang", "Yes, every page in English and Hindi.");
    changed = {
      ...changed,
      questionStates: {
        ...changed.questionStates,
        "q-missing-2": {
          ...changed.questionStates["q-missing-2"],
          answer: "About 11 pages: home, 6 service pages, about, careers, contact and the portal login page. No blog for now.",
        },
      },
    };
    const signals = scopeChangeSignals(changed, state);
    expect(signals.changes.map((c) => c.kind).sort()).toEqual(["added", "modified"]);

    const co = draftChangeOrder(changed, state, NOW, "co-1");
    expect(co).not.toBeNull();
    if (!co) return;
    const delta = (type: string) => co.moduleDeltas.find((d) => d.type === type);
    expect(delta("multilingual")).toMatchObject({ hoursBefore: 0, hoursAfter: 26 });
    expect(delta("pages")).toMatchObject({ hoursDelta: -5 });
    expect(delta("cms")).toMatchObject({ hoursAfter: 0, hoursDelta: -16 });
    expect(co.hoursDelta).toBeGreaterThan(0);
    expect(co.totalDelta).toBe(co.subtotalDelta + co.contingencyDelta + co.taxDelta);

    // The change order can't go to the client until the user approves it.
    expect(() => changeOrderMarkdown(changed, co, baseline.settings)).toThrow(/Approve/);
    state = upsertChangeOrder(state, co);
    const decided = decideChangeOrder(changed, state, "co-1", "approved", NOW);
    expect(decided.ok).toBe(true);
    if (!decided.ok) return;
    state = decided.state;
    const coDoc = changeOrderMarkdown(changed, state.changeOrders[0], baseline.settings);
    expect(coDoc).toContain("Change order CO-1");
    expect(coDoc).toContain("Yes, every page in English and Hindi.");

    // 4. After approval the new scope is the baseline: nothing more to change.
    expect(effectiveBaseline(state)?.scope).toEqual(co.scopeAfter);
    expect(scopeChangeSignals(changed, state).changes).toEqual([]);
    expect(draftChangeOrder(changed, state, NOW)).toBeNull();
  });
});
