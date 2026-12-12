import { describe, expect, it } from "vitest";
import {
  approveVersion,
  buildProposalVersion,
  createProposalState,
  isVersionStale,
  parseBudget,
  parseDates,
  paymentSchedule,
  proposalReadiness,
} from "@/lib/proposal/proposal";
import { normalizeSettings, settingsBlockers, formatMoney } from "@/lib/proposal/settings";
import { collectScope } from "@/lib/proposal/scope";
import { clientProposalMarkdown } from "@/lib/proposal/document";
import { confirmedNorthwind } from "./northwind-fixture";

const NOW = new Date("2026-12-11T09:00:00Z");

describe("settings", () => {
  it("starts with placeholders that block a client proposal", () => {
    const s = normalizeSettings(undefined);
    expect(s.currency).toBe("INR");
    expect(s.hourlyRateIsPlaceholder).toBe(true);
    expect(settingsBlockers(s).length).toBe(3);
  });

  it("clamps bad values and rejects unknown currencies and colours", () => {
    const s = normalizeSettings({ hourlyRate: -5, currency: "XXQ", accentColor: "red;}</style>", contingencyPercent: 900 });
    expect(s.hourlyRate).toBe(0);
    expect(s.currency).toBe("INR");
    expect(s.accentColor).toBe("#2563eb");
    expect(s.contingencyPercent).toBe(100);
  });

  it("checks that milestones add up to 100%", () => {
    const s = normalizeSettings({
      businessName: "X",
      hourlyRate: 10,
      paymentTermsReviewed: true,
      paymentMilestones: [{ id: "a", label: "Upfront", percent: 50 }],
    });
    expect(settingsBlockers(s)).toEqual(["Payment milestones add up to 50%, not 100%."]);
  });

  it("formats money in the chosen currency", () => {
    expect(formatMoney(125000, { currency: "INR", locale: "en-IN" })).toBe("₹1,25,000");
    expect(formatMoney(1250, { currency: "USD", locale: "en-US" })).toBe("$1,250");
  });
});

describe("parsing", () => {
  it("reads budgets in lakh, k and plain numbers", () => {
    expect(parseBudget("Around ₹8 to 10 lakh for this phase")).toEqual({ min: 800000, max: 1000000, currency: "INR" });
    expect(parseBudget("$20k max")).toEqual({ max: 20000, currency: "USD" });
    expect(parseBudget("Rs 5,00,000")).toEqual({ max: 500000, currency: "INR" });
    expect(parseBudget("flexible")).toEqual({ currency: null });
    expect(parseBudget("by 2027, about 3 lakh").max).toBe(300000);
  });

  it("reads dates in common formats, latest first", () => {
    const d = parseDates("Design by 31 January 2027, launch March 15, 2027");
    expect(d.map((x) => x.toISOString().slice(0, 10))).toEqual(["2027-03-15", "2027-01-31"]);
    expect(parseDates("2027-04-01")[0].toISOString().slice(0, 10)).toBe("2027-04-01");
  });

  it("splits payments so they add up to the total", () => {
    const s = normalizeSettings({ paymentMilestones: [
      { id: "a", label: "A", percent: 33.3 },
      { id: "b", label: "B", percent: 33.3 },
      { id: "c", label: "C", percent: 33.4 },
    ] });
    const lines = paymentSchedule(100001, s);
    expect(lines.reduce((a, l) => a + l.amount, 0)).toBe(100001);
  });
});

describe("scope and evidence", () => {
  it("leaves out pending answers and unclear requirements", () => {
    const project = confirmedNorthwind();
    const pending = {
      ...project,
      questionStates: {
        ...project.questionStates,
        "q-missing-2": { ...project.questionStates["q-missing-2"], proposedUpdate: { ...project.questionStates["q-missing-2"].proposedUpdate!, status: "pending" as const } },
      },
    };
    expect(collectScope(pending).some((s) => s.id === "answer:q-missing-2")).toBe(false);
    expect(collectScope(project).some((s) => s.id === "req-4")).toBe(false);
  });

  it("marks who recorded an answer", () => {
    const project = confirmedNorthwind();
    const pages = collectScope(project).find((s) => s.id === "answer:q-missing-2")!;
    expect(pages.evidence[0]).toMatchObject({ kind: "client_answer", recordedBy: "client" });
  });

  it("keeps items without a client quote out of the price and the client copy", () => {
    const project = confirmedNorthwind();
    const brief = project.editableBrief!;
    const withUserItem = {
      ...project,
      editableBrief: { ...brief, confirmedFeatures: [...brief.confirmedFeatures, { id: "f-x", text: "Live chat widget", source: "user_added" as const }] },
    };
    const state = createProposalState({ businessName: "Studio", hourlyRate: 1000, paymentTermsReviewed: true });
    const v = buildProposalVersion(withUserItem, state, NOW, "v1");
    expect(v.parts.heldBack.map((l) => l.text)).toEqual(["Live chat widget"]);
    expect(v.modules.some((m) => m.contributions.some((c) => c.scopeItemId === "brief:f-x"))).toBe(false);
    const res = approveVersion(withUserItem, { ...state, versions: [v] }, "v1", NOW);
    expect(res.ok).toBe(true);
    if (res.ok) expect(clientProposalMarkdown(withUserItem, res.state.versions[0])).not.toContain("Live chat");
  });
});

describe("readiness and approval", () => {
  it("marks an estimate preliminary and blocks approval before the client signs off", () => {
    const project = { ...confirmedNorthwind(), status: "awaiting_review" as const };
    const state = createProposalState({ businessName: "Studio", hourlyRate: 1000, paymentTermsReviewed: true });
    const v = buildProposalVersion(project, state, NOW, "v1");
    expect(v.preliminary).toBe(true);
    expect(proposalReadiness(project, state, v).blockers[0]).toMatch(/hasn't approved the brief/);
    const outside = { ...state, briefConfirmedOutside: true };
    expect(proposalReadiness(project, outside, v).blockers).toEqual([]);
  });

  it("blocks approval when the brief changed after the estimate", () => {
    const project = confirmedNorthwind();
    const state = createProposalState({ businessName: "Studio", hourlyRate: 1000, paymentTermsReviewed: true });
    const v = buildProposalVersion(project, state, NOW, "v1");
    const changed = {
      ...project,
      questionStates: { ...project.questionStates, "q-missing-2": { ...project.questionStates["q-missing-2"], answer: "20 pages" } },
    };
    expect(isVersionStale(v, changed)).toBe(true);
    const res = approveVersion(changed, { ...state, versions: [v] }, "v1", NOW);
    expect(res.ok).toBe(false);
  });

  it("blocks approval while contradictions or client change requests are open", () => {
    const base = confirmedNorthwind();
    const project = {
      ...base,
      contradictions: [{ id: "c1", statementA: "a", statementB: "b", relatedRequirementIds: [], explanation: "", potentialImpact: "", suggestedQuestion: "", resolutionStatus: "open" as const }],
      clientReview: { syncedAt: NOW.toISOString(), decisions: { "req-3": { decision: "changes_requested" as const, receivedAt: NOW.toISOString() } } },
    };
    const state = createProposalState({ businessName: "Studio", hourlyRate: 1000, paymentTermsReviewed: true });
    const v = buildProposalVersion(project, state, NOW, "v1");
    const { blockers } = proposalReadiness(project, state, v);
    expect(blockers.some((b) => /contradiction/.test(b))).toBe(true);
    expect(blockers.some((b) => /asked for a change/.test(b))).toBe(true);
  });

  it("numbers versions and flags the timeline against the client's date", () => {
    const project = confirmedNorthwind();
    let state = createProposalState({ businessName: "Studio", hourlyRate: 1000, paymentTermsReviewed: true, hoursPerWeek: 10 });
    const v1 = buildProposalVersion(project, state, NOW, "v1");
    state = { ...state, versions: [v1] };
    const v2 = buildProposalVersion(project, state, NOW, "v2");
    expect(v2.number).toBe(2);
    expect(v1.timeline.fit).toBe("over");
    expect(proposalReadiness(project, state, v1).warnings.join(" ")).toMatch(/runs past the client's date/);
  });
});

describe("client-facing wording", () => {
  it("puts titles in sentence case but keeps acronyms and brand names", async () => {
    const { sentenceCase } = await import("@/lib/proposal/proposal");
    expect(sentenceCase("Lead Generation Features")).toBe("Lead generation features");
    expect(sentenceCase("SEO Migration From WordPress")).toBe("SEO migration from WordPress");
  });

  it("treats near-identical questions as one", async () => {
    const { similarQuestion } = await import("@/lib/proposal/proposal");
    const a = "What is the exact calendar date of the upcoming board meeting?";
    expect(similarQuestion(a, "When exactly is the board meeting, and what milestone needs to be ready by then?")).toBe(true);
    expect(similarQuestion(a, "What is the exact date of the board meeting, and what is the target date for the launch?")).toBe(true);
    expect(similarQuestion(a, "Will your team provide all text content and images?")).toBe(false);
  });
});

describe("scope lines", () => {
  it("tells requests apart from descriptions", async () => {
    const { looksLikeRequest } = await import("@/lib/proposal/proposal");
    expect(looksLikeRequest("Northwind Logistics and our website looks really outdated.")).toBe(false);
    expect(looksLikeRequest("Our current site is on WordPress.")).toBe(false);
    expect(looksLikeRequest("We need customers to book a slot online.")).toBe(true);
  });
});
