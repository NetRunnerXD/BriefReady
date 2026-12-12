import { describe, expect, it } from "vitest";
import { resolvePolicy } from "@/lib/agent/policy";
import type { AgentPolicy } from "@/types/agent";

describe("agent policy defaults", () => {
  it("fills new settings for policies saved before they existed", () => {
    const old = {
      level: "L1",
      allowedRecipients: [],
      allowedDomains: [],
      sendHours: null,
      dailySendCap: 3,
      nudgeAfterDays: 3,
      approvalTtlHours: 72,
      userId: "u",
      projectId: "p",
      updatedAt: "2026-01-01T00:00:00.000Z",
    } as unknown as AgentPolicy;
    const r = resolvePolicy(old);
    expect(r.tone).toBe("friendly");
    expect(r.maxRounds).toBe(4);
    expect(r.remindClient).toBe(true);
    expect(r.maxQuestionsPerEmail).toBe(8);
  });
});

import { draftQuestionEmail } from "@/lib/agent/tools/drafting";
import { createEmptyProject } from "@/lib/projects/store";

describe("email style", () => {
  const project = {
    ...createEmptyProject("Bakery site"),
    name: "Bakery site",
    analysis: {
      requirements: [],
      clarificationQuestions: ["Pickup or delivery?", "Which payment methods?", "Launch date?"].map((question, i) => ({
        id: `q${i}`,
        question,
        whyItMatters: "",
        relatedRequirementIds: [],
      })),
    },
  } as never;

  it("follows the owner's tone, sign-off and question limit", () => {
    const formal = draftQuestionEmail(project, { round: 0, ownerName: "Sam", recipient: "", tone: "formal", maxListed: 2 })!;
    expect(formal.body).toMatch(/^Hello,/);
    expect(formal.body).toContain("Kind regards,\nSam");
    expect(formal.body).toContain("...and 1 more on the review page.");

    const signed = draftQuestionEmail(project, { round: 0, ownerName: "Sam", recipient: "", signature: "Cheers, Sam at Studio" })!;
    expect(signed.body.trim().endsWith("Cheers, Sam at Studio")).toBe(true);
    expect(signed.body).toMatch(/^Hi,/);
  });
});
