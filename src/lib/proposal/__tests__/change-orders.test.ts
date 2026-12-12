import { describe, expect, it } from "vitest";
import { detectScopeChanges, decideChangeOrder, draftChangeOrder, upsertChangeOrder } from "@/lib/proposal/change-orders";
import { approveVersion, buildProposalVersion, createProposalState } from "@/lib/proposal/proposal";
import { answerAndApply, confirmedNorthwind } from "./northwind-fixture";
import type { ScopeItem } from "@/types/proposal";
import type { WorkspaceProject } from "@/types/project";

const NOW = new Date("2026-12-11T09:00:00Z");

function item(id: string, text: string, quoted = true): ScopeItem {
  return {
    id,
    title: id,
    text,
    role: "build",
    evidence: quoted ? [{ kind: "client_answer", quote: text, verified: true }] : [],
    hasClientQuote: quoted,
  };
}

describe("detectScopeChanges", () => {
  it("reports added, removed and changed items", () => {
    const before = [item("a", "10 pages"), item("b", "Blog")];
    const after = [item("a", "12 pages"), item("c", "Hindi version")];
    const changes = detectScopeChanges(before, after);
    expect(changes.map((c) => `${c.kind}:${c.scopeItemId}`).sort()).toEqual(["added:c", "modified:a", "removed:b"]);
    const mod = changes.find((c) => c.kind === "modified")!;
    expect(mod.before).toBe("10 pages");
    expect(mod.after).toBe("12 pages");
  });

  it("treats a role change as a change", () => {
    const changes = detectScopeChanges([item("a", "Blog")], [{ ...item("a", "Blog"), role: "excluded" }]);
    expect(changes).toHaveLength(1);
    expect(changes[0].kind).toBe("modified");
  });

  it("finds nothing when the scope is the same", () => {
    expect(detectScopeChanges([item("a", "10 pages")], [item("a", " 10 pages ")])).toEqual([]);
  });
});

function approvedState(project: WorkspaceProject, overrides = {}) {
  let state = createProposalState({ businessName: "Studio", hourlyRate: 1000, paymentTermsReviewed: true });
  state = { ...state, overrides };
  const v = buildProposalVersion(project, state, NOW, "v1");
  const res = approveVersion(project, { ...state, versions: [v] }, "v1", NOW);
  if (!res.ok) throw new Error(res.blockers.join("; "));
  return res.state;
}

function withPages(project: WorkspaceProject, answer: string): WorkspaceProject {
  return {
    ...project,
    questionStates: { ...project.questionStates, "q-missing-2": { ...project.questionStates["q-missing-2"], answer } },
  };
}

describe("draftChangeOrder", () => {
  it("returns nothing without an approved proposal or without changes", () => {
    const project = confirmedNorthwind();
    expect(draftChangeOrder(project, createProposalState(), NOW)).toBeNull();
    expect(draftChangeOrder(project, approvedState(project), NOW)).toBeNull();
  });

  it("prices more pages at the agreed rate, with overheads", () => {
    const project = confirmedNorthwind();
    const state = approvedState(project);
    const co = draftChangeOrder(withPages(project, "About 14 pages: home, 6 service pages, about, careers, contact, blog and the portal login page."), state, NOW, "co")!;
    expect(co.changes).toHaveLength(1);
    const pages = co.moduleDeltas.find((d) => d.type === "pages")!;
    expect(pages.hoursDelta).toBe(10);
    expect(pages.costDelta).toBe(10_000);
    expect(co.moduleDeltas.find((d) => d.type === "qa")!.hoursDelta).toBe(1.5);
    expect(co.moduleDeltas.find((d) => d.type === "project_management")!.hoursDelta).toBe(1);
    expect(co.subtotalDelta).toBe(12_500);
    expect(co.totalDelta).toBe(co.subtotalDelta + co.contingencyDelta + co.taxDelta);
  });

  it("moves the user's own figure by the change instead of resetting it", () => {
    const project = confirmedNorthwind();
    const state = approvedState(project, { pages: 50 });
    const co = draftChangeOrder(withPages(project, "About 14 pages: home, 6 service pages, about, careers, contact, blog and the portal login page."), state, NOW, "co")!;
    const pages = co.moduleDeltas.find((d) => d.type === "pages")!;
    expect(pages.hoursBefore).toBe(50);
    expect(pages.hoursAfter).toBe(60);
  });

  it("holds back new asks without a client quote and doesn't price them", () => {
    const project = confirmedNorthwind();
    const state = approvedState(project);
    const brief = project.editableBrief!;
    const withUserItem: WorkspaceProject = {
      ...project,
      editableBrief: { ...brief, confirmedFeatures: [...brief.confirmedFeatures, { id: "f-x", text: "Live chat widget", source: "user_added" }] },
    };
    expect(draftChangeOrder(withUserItem, state, NOW)).toBeNull();
  });

  it("refuses to approve a change order once the brief has moved on", () => {
    const project = confirmedNorthwind();
    let state = approvedState(project);
    const changed = withPages(project, "About 14 pages: home, 6 service pages, about, careers, contact, blog and the portal login page.");
    const co = draftChangeOrder(changed, state, NOW, "co")!;
    state = upsertChangeOrder(state, co);
    const movedOn = answerAndApply(
      { ...changed, analysis: { ...changed.analysis!, clarificationQuestions: [...changed.analysis!.clarificationQuestions, { id: "q-x", question: "Do you need site search?", priority: "low", impactArea: "Scope & Effort", whyItMatters: "", sourceType: "missing" }] } },
      "q-x",
      "Yes, a site search bar."
    );
    const res = decideChangeOrder(movedOn, state, "co", "approved", NOW);
    expect(res.ok).toBe(false);
    // Dismissing is always allowed.
    expect(decideChangeOrder(movedOn, state, "co", "dismissed", NOW).ok).toBe(true);
  });

  it("keeps the number when a draft is redrafted", () => {
    const project = confirmedNorthwind();
    let state = approvedState(project);
    const first = draftChangeOrder(withPages(project, "About 13 pages: home and more"), state, NOW, "co-a")!;
    state = upsertChangeOrder(state, first);
    const second = draftChangeOrder(withPages(project, "About 15 pages: home and more"), state, NOW, "co-b")!;
    expect(second.id).toBe(first.id);
    expect(second.number).toBe(first.number);
    expect(upsertChangeOrder(state, second).changeOrders).toHaveLength(1);
  });
});
