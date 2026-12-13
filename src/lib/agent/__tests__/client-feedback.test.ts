import { describe, expect, it } from "vitest";
import { SAMPLE_NORTHWIND_REQUEST } from "@/lib/sample-request";
import { createEmptyProject } from "@/lib/projects/store";
import { analyzeProjectRequestDetailed } from "@/lib/analysis/analyzer";
import { findUnverifiedEvidence } from "@/lib/analysis/sources";
import { applyReviewUpdate } from "@/lib/share/review-update";
import { DryRunMailer, MemoryAgentStore, MemoryProjectRepository, MemoryShareGateway } from "@/lib/agent/memory";
import { decideApproval, startRun, tick } from "@/lib/agent/runner";
import type { AgentDeps } from "@/lib/agent/ports";
import type { AgentRun } from "@/types/agent";
import type { WorkspaceProject } from "@/types/project";

const USER = "user-1";
const PROJECT_ID = "northwind";

function setup(rewrite?: AgentDeps["rewriteRequirement"]) {
  let clock = Date.parse("2026-12-11T05:00:00.000Z");
  const now = () => new Date(clock).toISOString();
  const store = new MemoryAgentStore();
  const projects = new MemoryProjectRepository();
  const share = new MemoryShareGateway(now);
  const mailer = new DryRunMailer();
  projects.seed(USER, { ...createEmptyProject("Northwind ordering"), id: PROJECT_ID, requestText: SAMPLE_NORTHWIND_REQUEST });
  const deps: AgentDeps = {
    store,
    projects,
    share,
    mailer,
    analyze: analyzeProjectRequestDetailed,
    ...(rewrite ? { rewriteRequirement: rewrite } : {}),
    now,
    appUrl: "https://briefready.example",
    env: {},
  };
  return { deps, store, projects, share, mailer, advance: () => (clock += 10 * 60_000), now };
}

type Ctx = ReturnType<typeof setup>;

async function project(ctx: Ctx): Promise<WorkspaceProject> {
  return (await ctx.projects.get(USER, PROJECT_ID))!.project;
}

async function approveAll(ctx: Ctx) {
  for (const approval of await ctx.store.listApprovals(USER, { status: "pending" })) {
    await decideApproval(ctx.deps, {
      userId: USER,
      approvalId: approval.id,
      actorName: "Altraz",
      decision: { decision: "approve", edits: approval.kind === "send_email" ? { recipient: "dana@northwind.example" } : undefined },
    });
  }
}

async function clientSubmits(ctx: Ctx, update: Omit<Parameters<typeof applyReviewUpdate>[1], "clientName">) {
  const token = (await project(ctx)).shareToken!;
  const payload = (await ctx.share.get(token))!.payload;
  const applied = applyReviewUpdate(payload, { clientName: "Dana", ...update }, ctx.now());
  if (!applied.ok) throw new Error("update refused");
  ctx.share.setPayload(token, applied.next);
}

/** Ticks and approves until the run reaches one of the states, or gives up. */
async function runUntil(ctx: Ctx, runId: string, states: string[], onWaiting?: () => Promise<void>): Promise<AgentRun> {
  let r = (await ctx.store.getRun(USER, runId))!;
  for (let i = 0; i < 60; i++) {
    await tick(ctx.deps, { workerId: "test" });
    await approveAll(ctx);
    r = (await ctx.store.getRun(USER, runId))!;
    if (states.includes(r.state)) return r;
    if (r.state === "waiting_on_client" && onWaiting) await onWaiting();
    ctx.advance();
  }
  return r;
}

/** Answers every open question on the link, as the review page would. */
async function answerAll(ctx: Ctx) {
  const token = (await project(ctx)).shareToken!;
  const payload = (await ctx.share.get(token))!.payload;
  const open = payload.clarificationQuestions.filter((q) => !payload.clientAnswers[q.id]);
  if (!open.length) return;
  await clientSubmits(ctx, {
    questionAnswers: Object.fromEntries(open.map((q, i) => [q.id, `Answer ${i + 1}: we want this in the first release, for all 12 stores.`])),
  });
}

async function toSignoff(ctx: Ctx) {
  const run = await startRun(ctx.deps, { userId: USER, owner: { name: "Altraz", email: "owner@example.com" }, projectId: PROJECT_ID, level: "L1" });
  const r = await runUntil(ctx, run.id, ["ready_for_signoff"], () => answerAll(ctx));
  expect(r.state).toBe("ready_for_signoff");
  return run.id;
}

describe("agent acts on the client's review", () => {
  it("makes a requested change, tells the client what changed, and doesn't pause", async () => {
    const ctx = setup();
    const runId = await toSignoff(ctx);
    const req = (await project(ctx)).analysis!.requirements[0];
    const sentBefore = ctx.mailer.outbox.length;

    await clientSubmits(ctx, {
      requirementApprovals: { [req.id]: "changes_requested" },
      requirementNotes: { [req.id]: "Orders must also be exportable to CSV." },
      overallStatus: "changes_requested",
    });
    const r = await runUntil(ctx, runId, ["ready_for_signoff", "done"]);

    expect(r.facts.pauseReason).toBeUndefined();
    const p = await project(ctx);
    const updated = p.analysis!.requirements.find((x) => x.id === req.id)!;
    expect(updated.description).toContain("Orders must also be exportable to CSV.");
    expect(p.clientReview!.decisions[req.id]).toMatchObject({ handled: true, resolution: "applied", announced: true });
    expect(findUnverifiedEvidence(p)).toEqual([]);

    // The next email names the change instead of re-sending the same request.
    const next = ctx.mailer.outbox.slice(sentBefore);
    expect(next.length).toBeGreaterThanOrEqual(1);
    expect(next[0].text).toContain("I've made the changes you asked for:");
    expect(next[0].text).toContain(req.title);
    expect(next[0].subject).toMatch(/updated|Follow-up/i);
    // Told once: a later email doesn't list it again.
    for (const later of next.slice(1)) expect(later.text).not.toContain("I've made the changes you asked for:");
  });

  it("uses the model's wording when it rewrites the requirement", async () => {
    const ctx = setup(async ({ change }) => `Rewritten with: ${change}`);
    const runId = await toSignoff(ctx);
    const req = (await project(ctx)).analysis!.requirements[0];
    await clientSubmits(ctx, {
      requirementApprovals: { [req.id]: "changes_requested" },
      requirementNotes: { [req.id]: "Add CSV export." },
      overallStatus: "changes_requested",
    });
    await runUntil(ctx, runId, ["ready_for_signoff", "done"]);
    expect((await project(ctx)).analysis!.requirements.find((x) => x.id === req.id)!.description).toBe("Rewritten with: Add CSV export.");
  });

  it("asks the client to clarify a change with no detail and an answer that contradicts ours", async () => {
    const ctx = setup();
    const runId = await toSignoff(ctx);
    const before = await project(ctx);
    const req = before.analysis!.requirements[1];
    // The owner settled a question themself; the client later answers it differently.
    const q = before.analysis!.clarificationQuestions[0];
    const stored = (await ctx.projects.get(USER, PROJECT_ID))!;
    await ctx.projects.put(
      USER,
      { ...stored.project, questionStates: { ...stored.project.questionStates, [q.id]: { ...stored.project.questionStates[q.id], status: "answered", answer: "Only the 3 flagship stores.", answeredBy: undefined } } },
      stored.version
    );
    const sentBefore = ctx.mailer.outbox.length;

    await clientSubmits(ctx, {
      requirementApprovals: { [req.id]: "changes_requested" },
      questionAnswers: { [q.id]: "All 12 stores from day one." },
      overallStatus: "changes_requested",
    });
    const r = await runUntil(ctx, runId, ["waiting_on_client", "ready_for_signoff", "done"]);

    expect(r.facts.pauseReason).toBeUndefined();
    const p = await project(ctx);
    const asked = p.analysis!.clarificationQuestions.map((x) => x.question);
    expect(asked.some((t) => t.includes(`You asked for a change to "${req.title}"`))).toBe(true);
    expect(asked.some((t) => t.includes("All 12 stores from day one.") && t.includes("Only the 3 flagship stores."))).toBe(true);
    // The owner's answer is never overwritten by the client's.
    expect(p.questionStates[q.id].answer).toBe("Only the 3 flagship stores.");
    // A clarification email goes out, not the same sign-off request.
    const next = ctx.mailer.outbox.slice(sentBefore);
    expect(next.length).toBeGreaterThanOrEqual(1);
    expect(next[0].subject).toMatch(/Follow-up questions/);
    expect(next[0].text).toContain(req.title);
  });
});

describe("follow-up round", () => {
  it("picks up an answer to one of the new questions", async () => {
    const ctx = setup();
    const runId = await toSignoff(ctx);
    const req = (await project(ctx)).analysis!.requirements[1];
    await clientSubmits(ctx, { requirementApprovals: { [req.id]: "changes_requested" }, overallStatus: "changes_requested" });
    let r = await runUntil(ctx, runId, ["waiting_on_client"]);
    expect(r.state).toBe("waiting_on_client");

    const token = (await project(ctx)).shareToken!;
    const payload = (await ctx.share.get(token))!.payload;
    const asked = payload.clarificationQuestions.find((q) => q.question.includes(`You asked for a change to "${req.title}"`));
    expect(asked).toBeTruthy();
    ctx.advance();
    await clientSubmits(ctx, { questionAnswers: { [asked!.id]: "Customers should also be able to pay by invoice." } });
    const before = (await ctx.store.listEvents(USER, { runId })).length;
    r = await runUntil(ctx, runId, ["ready_for_signoff", "done", "questions_drafted"]);
    const events = (await ctx.store.listEvents(USER, { runId })).slice(before);
    const activity = events.find((e) => e.type === "client_activity" && e.actor === "client");
    expect(activity?.summary).toContain("1 answer");
    expect((await project(ctx)).questionStates[asked!.id]?.answer).toBe("Customers should also be able to pay by invoice.");
  });
});
