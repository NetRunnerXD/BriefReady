import { describe, expect, it } from "vitest";
import {
  classifyScopeItem,
  countLanguages,
  estimateScope,
  parsePageCount,
  stripNegated,
  withModuleHours,
} from "@/lib/proposal/estimator";
import { normalizeSettings } from "@/lib/proposal/settings";
import type { ScopeItem } from "@/types/proposal";

const settings = normalizeSettings({ hourlyRate: 1000, contingencyPercent: 10, taxPercent: 18, projectManagementPercent: 10, qaPercent: 20, launchHours: 4 });

function answer(id: string, text: string, title = "Client answer"): ScopeItem {
  return {
    id,
    title,
    text,
    role: "build",
    evidence: [{ kind: "client_answer", quote: text, verified: true, recordedBy: "client" }],
    hasClientQuote: true,
  };
}

describe("reading the client's words", () => {
  it("finds page counts in digits and words", () => {
    expect(parsePageCount("About 12 pages: home, 6 service pages")).toBe(12);
    expect(parsePageCount("twelve screens in total")).toBe(12);
    expect(parsePageCount("a homepage and a contact page")).toBeNull();
  });

  it("ignores things the client said they don't want", () => {
    expect(stripNegated("11 pages, no blog for now")).not.toMatch(/blog/);
    expect(classifyScopeItem(answer("a", "Five pages, without a blog"))).not.toContain("cms");
  });

  it("counts named languages", () => {
    expect(countLanguages("English, Hindi and Tamil")).toBe(3);
    expect(classifyScopeItem(answer("a", "Every page in English and Hindi"))).toContain("multilingual");
  });

  it("puts one answer into every module it names", () => {
    const types = classifyScopeItem(answer("a", "Customers log in to track shipments, and the quote form goes to HubSpot."));
    expect(types).toEqual(expect.arrayContaining(["portal", "leads", "crm_integration"]));
  });

  it("falls back to 'other' when no rule matches", () => {
    expect(classifyScopeItem(answer("a", "A loyalty stamp card for regulars"))).toEqual(["other"]);
  });

  it("estimates from quotes, not from analyzer boilerplate", () => {
    const item: ScopeItem = {
      id: "req-2",
      title: "Named system: WordPress",
      text: "Work with WordPress; confirm the exact integration or compliance scope.",
      role: "build",
      evidence: [{ kind: "request", quote: "Our current site is on WordPress.", verified: true }],
      hasClientQuote: true,
    };
    expect(classifyScopeItem(item)).toEqual(["migration"]);
  });
});

describe("estimateScope", () => {
  it("prices pages by count and adds overheads from the settings", () => {
    const { modules, totals } = estimateScope([answer("p", "10 pages")], settings);
    const pages = modules.find((m) => m.type === "pages")!;
    expect(pages.hoursExpected).toBe(58);
    expect(pages.cost).toBe(58_000);
    expect(modules.find((m) => m.type === "project_management")!.hours).toBe(5.8);
    expect(modules.find((m) => m.type === "qa")!.hours).toBe(11.6);
    expect(modules.find((m) => m.type === "launch")!.hours).toBe(4);
    expect(totals.buildHours).toBe(58);
    expect(totals.hours).toBe(79.4);
    expect(totals.subtotal).toBe(58_000 + 5_800 + 11_600 + 4_000);
    expect(totals.contingency).toBe(Math.round(totals.subtotal * 0.1));
    expect(totals.tax).toBe(Math.round((totals.subtotal + totals.contingency) * 0.18));
    expect(totals.total).toBe(totals.subtotal + totals.contingency + totals.tax);
    expect(totals.hoursLow).toBeLessThan(totals.hours);
    expect(totals.hoursHigh).toBeGreaterThan(totals.hours);
  });

  it("uses the largest page count once when several answers mention pages", () => {
    const { modules } = estimateScope([answer("a", "8 pages"), answer("b", "Actually 12 pages")], settings);
    const pages = modules.find((m) => m.type === "pages")!;
    expect(pages.hoursExpected).toBe(8 + 5 * 12);
    expect(pages.contributions.filter((c) => c.hours > 0)).toHaveLength(1);
  });

  it("counts a module's base once, with a small extra for more detail", () => {
    const { modules } = estimateScope([answer("a", "A modern design"), answer("b", "Corporate look")], settings);
    expect(modules.find((m) => m.type === "design")!.hoursExpected).toBe(24 + 4);
  });

  it("widens the range for vague words", () => {
    const vague = estimateScope([answer("a", "A modern design")], settings).modules[0];
    const specific = estimateScope([answer("a", "Corporate design with our brand colours")], settings).modules[0];
    const spread = (m: typeof vague) => (m.hoursHigh - m.hoursLow) / m.hoursExpected;
    expect(spread(vague)).toBeGreaterThan(spread(specific));
  });

  it("prices nothing and adds no overheads when there's nothing to build", () => {
    const { modules, totals } = estimateScope([{ ...answer("d", "Launch by 1 March 2027"), role: "deadline" }], settings);
    expect(modules).toEqual([]);
    expect(totals.total).toBe(0);
  });

  it("keeps the user's own hours and recomputes cost", () => {
    const { modules } = estimateScope([answer("p", "10 pages")], settings, { pages: 40 });
    const pages = modules.find((m) => m.type === "pages")!;
    expect(pages.overrideHours).toBe(40);
    expect(pages.hours).toBe(40);
    expect(pages.hoursExpected).toBe(58);
    expect(pages.cost).toBe(40_000);

    const back = withModuleHours(modules, "pages", undefined, settings);
    const reset = back.modules.find((m) => m.type === "pages")!;
    expect(reset.overrideHours).toBeUndefined();
    expect(reset.hours).toBe(58);
    expect(back.totals.subtotal).toBe(back.modules.reduce((a, m) => a + m.cost, 0));
  });
});
