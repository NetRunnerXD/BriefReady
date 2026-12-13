import { describe, expect, it } from "vitest";
import { SAMPLE_NORTHWIND_REQUEST } from "@/lib/sample-request";
import { createEmptyProject } from "@/lib/projects/store";
import { analyzeProjectRequestDetailed } from "@/lib/analysis/analyzer";
import { findUnverifiedEvidence, getProjectSources, verifyEvidenceRef } from "@/lib/analysis/sources";
import { applyReviewUpdate } from "@/lib/share/review-update";
import { DryRunMailer, MemoryAgentStore, MemoryProjectRepository, MemoryShareGateway } from "@/lib/agent/memory";
import { commandRun, decideApproval, startRun, tick } from "@/lib/agent/runner";
import type { AgentDeps, Analyzer } from "@/lib/agent/ports";
import type { AgentRun } from "@/types/agent";
import { DEFAULT_POLICY } from "@/lib/agent/policy";

const USER = "user-1";
const PROJECT_ID = "northwind";

function setup(env: Record<string, string> = {}) {
  let clock = Date.parse("2026-12-11T05:00:00.000Z");
  const now = () => new Date(clock).toISOString();
  const advance = (minutes: number) => {
    clock += minutes * 60_000;
  };
  const store = new MemoryAgentStore();
  const projects = new MemoryProjectRepository();
  const share = new MemoryShareGateway(now);
  const mailer = new DryRunMailer();
  // The real analyzer runs offline in tests (no API key), with recorded token usage so
  // cost and token accounting are exercised.
  const analyze: Analyzer = async (text) => ({
    ...(await analyzeProjectRequestDetailed(text)),
    usage: { inputTokens: 3200, outputTokens: 1800 },
  });
  projects.seed(USER, {
    ...createEmptyProject("Northwind ordering"),
    id: PROJECT_ID,
    requestText: SAMPLE_NORTHWIND_REQUEST,
  });
  const deps: AgentDeps = {
    store,
    projects,
    share,
    mailer,
    analyze,
    now,
    appUrl: "https://briefready.example",
    env: { AGENT_PRICE_INPUT_PER_MTOK: "0.3", AGENT_PRICE_OUTPUT_PER_MTOK: "2.5", ...env },
  };
  return { deps, store, projects, share, mailer, advance, now };
}

async function currentRun(store: MemoryAgentStore, id: string): Promise<AgentRun> {
  return (await store.getRun(USER, id))!;
}

/** The client answers every open question on the link, as the review page would submit it. */
async function clientAnswersAll(share: MemoryShareGateway, token: string, now: string) {
  const snap = await share.get(token);
  const payload = snap!.payload;
  const unanswered = payload.clarificationQuestions.filter((q) => !payload.clientAnswers[q.id]);
  const answers = Object.fromEntries(
    unanswered.map((q, i) => [q.id, `Answer ${i + 1}: we want this handled in the first release, for all 12 stores.`])
  );
  const applied = applyReviewUpdate(payload, { clientName: "Dana", questionAnswers: answers }, now);
  if (!applied.ok) throw new Error("update refused");
  share.setPayload(token, applied.next);
  return unanswered.length;
}

async function clientApproves(share: MemoryShareGateway, token: string, now: string) {
  const payload = (await share.get(token))!.payload;
  const applied = applyReviewUpdate(payload, { clientName: "Dana", overallStatus: "approved" }, now);
  if (!applied.ok) throw new Error("update refused");
  share.setPayload(token, applied.next);
}

describe("agent end to end: Northwind sample", () => {
  it("runs from request to signed-off outputs with every step approved, in dry run", async () => {
    const { deps, store, projects, share, mailer, advance, now } = setup();
    const run = await startRun(deps, { userId: USER, owner: { name: "Altraz", email: "owner@example.com" }, projectId: PROJECT_ID, level: "L1" });

    let r = run;
    let rounds = 0;
    let updatesApplied = 0;
    for (let i = 0; i < 60 && r.state !== "done"; i++) {
      await tick(deps, { workerId: "test" });
      r = await currentRun(store, run.id);
      const pending = await store.listApprovals(USER, { status: "pending" });
      for (const approval of pending) {
        const result = await decideApproval(deps, {
          userId: USER,
          approvalId: approval.id,
          actorName: "Altraz",
          decision: { decision: "approve", edits: approval.kind === "send_email" ? { recipient: "dana@northwind.example" } : undefined },
        });
        if (approval.kind === "send_email") {
          expect(result.mode).toBe("dry_run");
          expect(result.reviewUrl).toMatch(/^https:\/\/briefready\.example\/review\/[a-f0-9]+$/);
          // Sharing through the agent marks the project as out for review, like sharing by hand.
          const shared = (await projects.get(USER, PROJECT_ID))!.project;
          expect(shared.shareToken).toBeTruthy();
          expect(["awaiting_review", "approved"]).toContain(shared.status);
        } else {
          updatesApplied++;
        }
      }
      r = await currentRun(store, run.id);
      const { project } = (await projects.get(USER, PROJECT_ID))!;
      if (r.state === "waiting_on_client" && project.shareToken) {
        const answered = await clientAnswersAll(share, project.shareToken, now());
        if (answered) rounds++;
      }
      if (r.state === "ready_for_signoff" && project.shareToken) await clientApproves(share, project.shareToken, now());
      advance(10);
    }

    expect(r.state).toBe("done");
    expect(r.status).toBe("completed");
    expect(r.open).toBe(false);
    expect(rounds).toBeGreaterThanOrEqual(1);
    expect(updatesApplied).toBeGreaterThanOrEqual(1);

    // Nothing left the server: every email is in the dry-run outbox, with the real link in it.
    expect(mailer.outbox.length).toBeGreaterThanOrEqual(2);
    for (const mail of mailer.outbox) {
      expect(mail.to).toBe("dana@northwind.example");
      expect(mail.text).toContain("https://briefready.example/review/");
      expect(mail.text).not.toContain("{{review_link}}");
      expect(mail.replyTo).toBe("owner@example.com");
    }
    expect(store.sends).toHaveLength(0);

    // Quote fidelity: zero evidence strings that aren't exact substrings of a stored source.
    const { project } = (await projects.get(USER, PROJECT_ID))!;
    expect(findUnverifiedEvidence(project)).toEqual([]);
    const sources = getProjectSources(project);
    const refs = project.analysis!.requirements.flatMap((req) => req.evidenceRefs ?? []);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(verifyEvidenceRef(sources, ref)).toBe(true);
    expect(project.changeHistory.some((h) => h.source === "agent")).toBe(true);
    expect(project.checklistTasks.length).toBeGreaterThan(0);

    // Cost and latency are in the audit log.
    const events = await store.listEvents(USER, { runId: run.id, limit: 500 });
    const analysis = events.find((e) => e.type === "analysis")!;
    expect(analysis.latencyMs).toBeGreaterThanOrEqual(0);
    expect(analysis.tokens).toEqual({ input: 3200, output: 1800, estimated: false });
    expect(analysis.costUsd).toBeCloseTo((3200 * 0.3 + 1800 * 2.5) / 1e6);
    expect(analysis.promptHash).toMatch(/^[a-f0-9]{64}$/);
    expect(r.budget.modelCalls).toBe(1);
    expect(r.budget.costUsd).toBeGreaterThan(0);
    // Append-only, gap-free sequence.
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    expect(events.at(-1)?.type).toBe("completed");
    for (const type of ["run_started", "approval_requested", "approval_decided", "send_dry_run", "client_activity", "updates_applied", "consistency", "outputs"]) {
      expect(events.some((e) => e.type === type), type).toBe(true);
    }
  });

  it("waits for approval at L1 and never sends on its own", async () => {
    const { deps, store, mailer } = setup();
    const run = await startRun(deps, { userId: USER, owner: { name: "Altraz" }, projectId: PROJECT_ID });
    for (let i = 0; i < 10; i++) await tick(deps);
    const r = await currentRun(store, run.id);
    expect(r.state).toBe("questions_drafted");
    expect(r.status).toBe("awaiting_approval");
    expect(r.nextRunAt).toBeNull();
    expect(mailer.outbox).toHaveLength(0);
    // Without a recipient the send is refused and the approval stays open.
    const [approval] = await store.listApprovals(USER, { status: "pending" });
    await expect(decideApproval(deps, { userId: USER, approvalId: approval.id, actorName: "Altraz", decision: { decision: "approve" } })).rejects.toThrow(/email address/);
    expect((await store.getApproval(USER, approval.id))?.status).toBe("pending");
    expect(mailer.outbox).toHaveLength(0);
  });

  it("sends as the account owner, and logs a real send when the mailer sent it", async () => {
    const { deps, store, mailer } = setup();
    // Stands in for the connected Gmail: the per-send result says the mail really went out.
    const live = { mode: "dry_run" as const, send: async (mail: Parameters<typeof mailer.send>[0]) => ({ ...(await mailer.send(mail)), mode: "live" as const }) };
    deps.mailer = live;
    await store.putPolicy({ ...DEFAULT_POLICY, level: "L1", allowedRecipients: ["dana@northwind.example"], userId: USER, projectId: PROJECT_ID, updatedAt: "" });
    const run = await startRun(deps, { userId: USER, owner: { name: "Altraz" }, projectId: PROJECT_ID });
    for (let i = 0; i < 10; i++) await tick(deps);
    const [approval] = await store.listApprovals(USER, { status: "pending" });
    await decideApproval(deps, { userId: USER, approvalId: approval.id, actorName: "Altraz", decision: { decision: "approve" } });
    expect(mailer.outbox).toHaveLength(1);
    expect(mailer.outbox[0].userId).toBe(USER);
    const events = await store.listEvents(USER, { runId: run.id });
    expect(events.some((e) => e.type === "sent")).toBe(true);
    expect(events.some((e) => e.type === "send_dry_run")).toBe(false);
  });

  it("only suggests at L0 and pauses", async () => {
    const { deps, store } = setup();
    const run = await startRun(deps, { userId: USER, owner: { name: "Altraz" }, projectId: PROJECT_ID, level: "L0" });
    for (let i = 0; i < 10; i++) await tick(deps);
    const r = await currentRun(store, run.id);
    expect(r.status).toBe("paused");
    expect(r.facts.pauseReason).toBe("observe_only");
    expect(await store.listApprovals(USER, { status: "pending" })).toHaveLength(0);
    const events = await store.listEvents(USER, { runId: run.id });
    expect(events.some((e) => e.type === "suggestion")).toBe(true);
    // Moving to L1 and resuming drafts the same step for approval.
    await commandRun(deps, { userId: USER, runId: run.id, action: "set_level", level: "L1" });
    await commandRun(deps, { userId: USER, runId: run.id, action: "resume" });
    await tick(deps);
    expect((await currentRun(store, run.id)).state).toBe("questions_drafted");
  });

  it("at L2 waits for the first email, then sends the reminder on its own", async () => {
    const { deps, store, mailer, advance } = setup();
    await store.putPolicy({ ...DEFAULT_POLICY, level: "L2", allowedRecipients: ["dana@northwind.example"], nudgeAfterDays: 1, userId: USER, projectId: PROJECT_ID, updatedAt: "" });
    const run = await startRun(deps, { userId: USER, owner: { name: "Altraz" }, projectId: PROJECT_ID });
    for (let i = 0; i < 10; i++) await tick(deps);
    expect(mailer.outbox).toHaveLength(0);
    const [first] = await store.listApprovals(USER, { status: "pending" });
    await decideApproval(deps, { userId: USER, approvalId: first.id, actorName: "Altraz", decision: { decision: "approve" } });
    expect(mailer.outbox).toHaveLength(1);

    // No reply for a day: the follow-up goes out without anyone approving it.
    advance(25 * 60);
    for (let i = 0; i < 5; i++) {
      await tick(deps);
      advance(60);
    }
    expect(mailer.outbox).toHaveLength(2);
    expect(mailer.outbox[1].to).toBe("dana@northwind.example");
    expect(await store.listApprovals(USER, { status: "pending" })).toHaveLength(0);
    const events = await store.listEvents(USER, { runId: run.id, limit: 500 });
    expect(events.some((e) => e.type === "approval_decided" && e.actor === "agent")).toBe(true);
  });

  it("with full autonomy, runs to signed-off outputs with no one approving", async () => {
    const { deps, store, projects, share, mailer, advance, now } = setup();
    await store.putPolicy({ ...DEFAULT_POLICY, level: "L1", fullAutonomy: true, allowedRecipients: ["dana@northwind.example"], userId: USER, projectId: PROJECT_ID, updatedAt: "" });
    const run = await startRun(deps, { userId: USER, owner: { name: "Altraz", email: "owner@example.com" }, projectId: PROJECT_ID });

    let r = run;
    for (let i = 0; i < 60 && r.state !== "done"; i++) {
      await tick(deps, { workerId: "test" });
      r = await currentRun(store, run.id);
      const { project } = (await projects.get(USER, PROJECT_ID))!;
      if (r.state === "waiting_on_client" && project.shareToken) await clientAnswersAll(share, project.shareToken, now());
      if (r.state === "ready_for_signoff" && project.shareToken) await clientApproves(share, project.shareToken, now());
      advance(10);
    }

    expect(r.state).toBe("done");
    expect(r.status).toBe("completed");
    expect(mailer.outbox.length).toBeGreaterThanOrEqual(2);
    for (const mail of mailer.outbox) expect(mail.to).toBe("dana@northwind.example");
    const events = await store.listEvents(USER, { runId: run.id, limit: 500 });
    const decided = events.filter((e) => e.type === "approval_decided");
    expect(decided.length).toBeGreaterThan(0);
    // Every approval was taken by the agent itself; the owner never had to step in.
    expect(decided.every((e) => e.actor === "agent")).toBe(true);
    expect(events.some((e) => e.type === "updates_applied")).toBe(true);
    expect(await store.listApprovals(USER, { status: "pending" })).toHaveLength(0);
  });

  it("leaves an automatic send for the owner when a send rule blocks it", async () => {
    const { deps, store, mailer, advance } = setup();
    const policy = { ...DEFAULT_POLICY, level: "L3" as const, allowedRecipients: ["dana@northwind.example"], nudgeAfterDays: 1, userId: USER, projectId: PROJECT_ID, updatedAt: "" };
    await store.putPolicy(policy);
    const run = await startRun(deps, { userId: USER, owner: { name: "Altraz" }, projectId: PROJECT_ID });
    for (let i = 0; i < 10; i++) await tick(deps);
    const [first] = await store.listApprovals(USER, { status: "pending" });
    await decideApproval(deps, { userId: USER, approvalId: first.id, actorName: "Altraz", decision: { decision: "approve" } });
    // The owner takes the address off the list; the reminder can't go out on its own.
    await store.putPolicy({ ...policy, allowedRecipients: [] });
    advance(25 * 60);
    for (let i = 0; i < 5; i++) {
      await tick(deps);
      advance(60);
    }
    expect(mailer.outbox).toHaveLength(1);
    const pending = await store.listApprovals(USER, { status: "pending" });
    expect(pending).toHaveLength(1);
    expect(pending[0].note).toMatch(/email address/);
    const events = await store.listEvents(USER, { runId: run.id, limit: 500 });
    expect(events.some((e) => /Couldn't send this on its own/.test(e.summary))).toBe(true);
  });

  it("stops everything with the kill switch and on cancel", async () => {
    const { deps, store } = setup({ AGENT_ENABLED: "false" });
    await expect(startRun(deps, { userId: USER, owner: { name: "A" }, projectId: PROJECT_ID })).rejects.toThrow(/switched off/);
    expect(await tick(deps)).toMatchObject({ enabled: false, processed: 0 });

    const on = setup();
    const run = await startRun(on.deps, { userId: USER, owner: { name: "A" }, projectId: PROJECT_ID });
    await expect(startRun(on.deps, { userId: USER, owner: { name: "A" }, projectId: PROJECT_ID })).rejects.toThrow(/already working/);
    for (let i = 0; i < 5; i++) await tick(on.deps);
    await commandRun(on.deps, { userId: USER, runId: run.id, action: "cancel" });
    const r = await currentRun(on.store, run.id);
    expect(r).toMatchObject({ state: "cancelled", status: "cancelled", open: false, nextRunAt: null });
    expect(await on.store.listApprovals(USER, { status: "pending" })).toHaveLength(0);
    expect(store.runs.size).toBe(0);
  });

  it("pauses when the run's budget is used up", async () => {
    const { deps, store } = setup({ AGENT_MAX_STEPS: "2" });
    const run = await startRun(deps, { userId: USER, owner: { name: "A" }, projectId: PROJECT_ID });
    for (let i = 0; i < 6; i++) await tick(deps);
    const r = await currentRun(store, run.id);
    expect(r.status).toBe("paused");
    expect(r.facts.pauseReason).toBe("budget");
    const events = await store.listEvents(USER, { runId: run.id });
    expect(events.some((e) => e.type === "budget_exceeded")).toBe(true);
  });
});
