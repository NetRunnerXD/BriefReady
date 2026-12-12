import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ProposalPanel } from "@/components/proposal/ProposalPanel";
import { createProposalState } from "@/lib/proposal/proposal";
import { confirmedNorthwind } from "@/lib/proposal/__tests__/northwind-fixture";

const noop = () => {};

describe("ProposalPanel", () => {
  it("shows placeholders and blocks approval until the user sets rates and terms", () => {
    const html = renderToStaticMarkup(<ProposalPanel project={confirmedNorthwind()} onChange={noop} onFeedback={noop} />);
    expect(html).toContain("Placeholder");
    expect(html).toContain("Set your hourly rate");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Approve for client/);
  });

  it("shows the priced modules, the client's words and an enabled approval once settings are real", () => {
    const project = {
      ...confirmedNorthwind(),
      proposal: createProposalState({ businessName: "Example Studio", hourlyRate: 2000, paymentTermsReviewed: true }),
    };
    const html = renderToStaticMarkup(<ProposalPanel project={project} onChange={noop} onFeedback={noop} />);
    expect(html).toContain("Pages and templates");
    expect(html).toContain("About 12 pages");
    expect(html).toContain("Ready for your approval.");
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Approve for client/);
    expect(html).toContain("₹6,89,700");
  });

  it("leads with a plain summary and folds finished rates into one line", () => {
    const project = {
      ...confirmedNorthwind(),
      proposal: createProposalState({ businessName: "Example Studio", hourlyRate: 2000, paymentTermsReviewed: true }),
    };
    const html = renderToStaticMarkup(<ProposalPanel project={project} onChange={noop} onFeedback={noop} />);
    expect(html).toContain("Quote total");
    expect(html).toMatch(/About \d+ weeks?/);
    expect(html).toContain("Example Studio · ₹2,000 an hour");
    // The rates form stays closed once everything in it is set.
    expect(html).not.toContain("How the client pays");
  });

  it("opens the rates form with presets while anything is still a placeholder", () => {
    const html = renderToStaticMarkup(<ProposalPanel project={confirmedNorthwind()} onChange={noop} onFeedback={noop} />);
    expect(html).toContain("How the client pays");
    expect(html).toContain("50 / 50");
    expect(html).toContain("Uses a placeholder rate");
  });
});
