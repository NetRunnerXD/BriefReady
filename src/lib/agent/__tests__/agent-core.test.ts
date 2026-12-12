import { describe, expect, it } from "vitest";
import {
  canTransition,
  InvalidTransitionError,
  isGate,
  phaseFor,
  reachableStates,
  statusFor,
  transition,
} from "@/lib/agent/state-machine";
import { checkSend, decide, DEFAULT_POLICY, isRecipientAllowed, resolvePolicy, withinSendHours } from "@/lib/agent/policy";
import { addModelCall, checkBudget, costOfCall, emptyBudget, getBudgetLimits, isAgentEnabled } from "@/lib/agent/budget";
import { AGENT_TOOLS, toFunctionDeclarations } from "@/lib/agent/tools/registry";
import { drainQueue, isDue } from "@/lib/jobs/queue";
import { eventsToCsv, promptHash } from "@/lib/agent/audit";
import { addSource, findUnverifiedEvidence, makeEvidenceRef, sourceIdFor, verifyEvidenceRef } from "@/lib/analysis/sources";
import { createEmptyProject } from "@/lib/projects/store";
import { applyWithRetry } from "@/lib/projects/workspace-actions";
import { MemoryProjectRepository } from "@/lib/agent/memory";
import { AgentStateSchema, REVIEW_LINK_PLACEHOLDER, type AgentEvent, type AgentPolicy, type SendEmailDraft } from "@/types/agent";

describe("state machine", () => {
  it("follows the clarification loop from request to done", () => {
    let s = transition("received", "triage_ok");
    s = transition(s, "analyzed");
    s = transition(s, "questions_ready");
    expect(s).toBe("questions_drafted");
    s = transition(s, "send_approved");
    expect(s).toBe("waiting_on_client");
    s = transition(s, "answers_received");
    s = transition(s, "updates_ready");
    expect(s).toBe("reply_ingested");
    s = transition(s, "updates_approved");
    s = transition(s, "clean");
    expect(s).toBe("signoff_drafted");
    s = transition(s, "send_approved");
    s = transition(s, "client_signed");
    s = transition(s, "outputs_ready");
    expect(s).toBe("done");
  });

  it("refuses transitions the table doesn't list", () => {
    expect(() => transition("received", "send_approved")).toThrow(InvalidTransitionError);
    expect(() => transition("analyzed", "client_signed")).toThrow(InvalidTransitionError);
    // A model can't skip the approval gate.
    expect(canTransition("analyzed", "send_approved")).toBe(false);
    expect(canTransition("reply_ingested", "clean")).toBe(false);
  });

  it("ends from anywhere on fail or cancel, and nothing leaves an end state", () => {
    expect(transition("waiting_on_client", "cancel")).toBe("cancelled");
    expect(transition("questions_drafted", "fail")).toBe("failed");
    expect(() => transition("done", "triage_ok")).toThrow();
    expect(() => transition("cancelled", "fail")).toThrow();
  });

  it("gives gate states no phase and maps statuses", () => {
    expect(isGate("questions_drafted")).toBe(true);
    expect(phaseFor("questions_drafted")).toBeNull();
    expect(phaseFor("signoff_drafted")).toBeNull();
    expect(phaseFor("waiting_on_client")).toBe("watch_client");
    expect(statusFor("questions_drafted")).toBe("awaiting_approval");
    expect(statusFor("reply_ingested", { gate: true })).toBe("awaiting_approval");
    expect(statusFor("waiting_on_client")).toBe("waiting_on_client");
    expect(statusFor("done")).toBe("completed");
    expect(statusFor("triaged")).toBe("active");
  });

  it("can reach every non-cancelled state from received", () => {
    const reachable = reachableStates();
    for (const state of AgentStateSchema.options) {
      if (state === "cancelled") continue;
      expect(reachable.has(state), state).toBe(true);
    }
  });
});

describe("policy", () => {
  it("suggests at L0 and asks at L1", () => {
    expect(decide("send_email", "L0", { purpose: "nudge" })).toBe("suggest");
    expect(decide("apply_updates", "L0")).toBe("suggest");
    expect(decide("send_email", "L1", { purpose: "nudge" })).toBe("approval");
    expect(decide("apply_updates", "L1")).toBe("approval");
  });

  it("sends reminders on its own at L2 and follow-up questions at L3", () => {
    expect(decide("send_email", "L2", { purpose: "nudge" })).toBe("auto");
    expect(decide("send_email", "L2", { purpose: "questions" })).toBe("approval");
    expect(decide("send_email", "L3", { purpose: "nudge" })).toBe("auto");
    expect(decide("send_email", "L3", { purpose: "questions" })).toBe("auto");
  });

  it("always asks for the first email, the sign-off and brief changes", () => {
    for (const level of ["L2", "L3"] as const) {
      expect(decide("send_email", level, { purpose: "questions", firstContact: true })).toBe("approval");
      expect(decide("send_email", level, { purpose: "nudge", firstContact: true })).toBe("approval");
      expect(decide("send_email", level, { purpose: "signoff" })).toBe("approval");
      expect(decide("apply_updates", level)).toBe("approval");
    }
  });

  it("keeps a stored level and fills in defaults", () => {
    const stored: AgentPolicy = { ...DEFAULT_POLICY, level: "L3", userId: "u", projectId: "p", updatedAt: "" };
    expect(resolvePolicy(stored).level).toBe("L3");
    expect(resolvePolicy(null)).toEqual(DEFAULT_POLICY);
  });

  it("allows only listed recipients unless the owner typed the address", () => {
    const rules = { allowedRecipients: ["Dana@Northwind.example"], allowedDomains: ["acme.example"] };
    expect(isRecipientAllowed("dana@northwind.example", rules)).toBe(true);
    expect(isRecipientAllowed("ops@acme.example", rules)).toBe(true);
    expect(isRecipientAllowed("someone@else.example", rules)).toBe(false);
    expect(isRecipientAllowed("someone@else.example", rules, { enteredByOwner: true })).toBe(true);
    expect(isRecipientAllowed("not-an-email", rules, { enteredByOwner: true })).toBe(false);
  });

  it("checks send hours in the owner's time zone", () => {
    const rules = { sendHours: { start: 9, end: 18, timeZone: "Asia/Kolkata" } };
    expect(withinSendHours(rules, new Date("2026-12-11T05:00:00Z"))).toBe(true); // 10:30 IST
    expect(withinSendHours(rules, new Date("2026-12-11T15:00:00Z"))).toBe(false); // 20:30 IST
    expect(withinSendHours({ sendHours: null }, new Date())).toBe(true);
  });

  it("blocks sends without the review link, over the daily cap or with header injection", () => {
    const draft: SendEmailDraft = {
      purpose: "questions",
      recipient: "dana@northwind.example",
      subject: "Questions",
      body: `See ${REVIEW_LINK_PLACEHOLDER}`,
      questionIds: [],
      newQuestions: [],
    };
    const rules = { ...DEFAULT_POLICY, allowedRecipients: ["dana@northwind.example"] };
    const now = new Date();
    expect(checkSend(draft, rules, { now, sentToday: 0, enteredByOwner: false }).ok).toBe(true);
    expect(checkSend({ ...draft, body: "no link" }, rules, { now, sentToday: 0, enteredByOwner: false }).ok).toBe(false);
    expect(checkSend(draft, rules, { now, sentToday: 3, enteredByOwner: false }).ok).toBe(false);
    expect(checkSend({ ...draft, subject: "a\r\nBcc: x@y.z" }, rules, { now, sentToday: 0, enteredByOwner: false }).ok).toBe(false);
    expect(checkSend({ ...draft, recipient: "" }, rules, { now, sentToday: 0, enteredByOwner: false }).ok).toBe(false);
  });
});

describe("budget and kill switch", () => {
  it("reads limits from env and stops when one is reached", () => {
    const limits = getBudgetLimits({ AGENT_MAX_STEPS: "2", AGENT_MAX_COST_USD: "0.5" });
    const facts = { repeatCount: 0 } as never;
    expect(checkBudget({ budget: emptyBudget(), facts }, limits).ok).toBe(true);
    expect(checkBudget({ budget: { ...emptyBudget(), steps: 2 }, facts }, limits).ok).toBe(false);
    expect(checkBudget({ budget: { ...emptyBudget(), costUsd: 0.5 }, facts }, limits).ok).toBe(false);
    expect(checkBudget({ budget: { ...emptyBudget(), modelCalls: 5 }, facts }, limits, { willCallModel: true }).ok).toBe(false);
    expect(checkBudget({ budget: emptyBudget(), facts: { repeatCount: 5 } as never }, limits).ok).toBe(false);
  });

  it("prices calls from env and estimates tokens when the provider gives none", () => {
    const priced = costOfCall({ inputTokens: 1_000_000, outputTokens: 500_000 }, { prompt: "", output: "" }, { inputPerMTok: 0.3, outputPerMTok: 2.5 });
    expect(priced.costUsd).toBeCloseTo(1.55);
    expect(priced.estimated).toBe(false);
    const estimated = costOfCall(undefined, { prompt: "x".repeat(400), output: "y".repeat(40) }, { inputPerMTok: 0, outputPerMTok: 0 });
    expect(estimated).toMatchObject({ input: 100, output: 10, estimated: true, priced: false, costUsd: 0 });
    const b = addModelCall(emptyBudget(), priced, 1200);
    expect(b).toMatchObject({ modelCalls: 1, inputTokens: 1_000_000, latencyMs: 1200 });
  });

  it("is switched off with AGENT_ENABLED=false", () => {
    expect(isAgentEnabled({})).toBe(true);
    expect(isAgentEnabled({ AGENT_ENABLED: "false" })).toBe(false);
    expect(isAgentEnabled({ AGENT_ENABLED: "FALSE " })).toBe(false);
  });
});

describe("tool registry", () => {
  it("exposes only read-only tools to a model", () => {
    expect(AGENT_TOOLS.every((t) => t.sideEffect === "none")).toBe(true);
    const names = toFunctionDeclarations().map((d) => d.name);
    expect(names).toEqual(["read_project", "analyze_request", "draft_questions", "ingest_reply", "check_consistency", "generate_outputs"]);
    for (const forbidden of ["send_to_client", "send_email", "apply_updates", "create_tickets", "notify"]) {
      expect(names).not.toContain(forbidden);
    }
    expect(toFunctionDeclarations()[2].parameters).toMatchObject({ type: "object" });
  });
});

describe("evidence sources", () => {
  const base = { ...createEmptyProject("p"), requestText: "We need online ordering for 12 stores by March." };

  it("stores the exact slice of the source as the quote", () => {
    const source = { id: sourceIdFor("client_answer", "q1", "Pickup only, no delivery."), kind: "client_answer" as const, label: "a", text: "Pickup only, no delivery.", createdAt: "" };
    const ref = makeEvidenceRef(source, "pickup only")!;
    expect(ref.quote).toBe("Pickup only");
    expect(verifyEvidenceRef([source], ref)).toBe(true);
    expect(verifyEvidenceRef([source], { ...ref, quote: "Delivery only" })).toBe(false);
    expect(makeEvidenceRef(source, "drone delivery")).toBeNull();
  });

  it("finds evidence that isn't in a stored source", () => {
    const source = { id: "client_answer:q1:x", kind: "client_answer" as const, label: "a", text: "Pickup only.", createdAt: "" };
    const withSource = addSource(base, source);
    expect(addSource(withSource, source).sources).toHaveLength(1);
    const project = {
      ...withSource,
      analysis: {
        requirements: [
          { id: "r1", title: "t", description: "d", category: "c", status: "confirmed", evidence: "online ordering", evidenceRefs: [{ sourceId: source.id, start: 0, end: 6, quote: "Pickup" }] },
          { id: "r2", title: "t", description: "d", category: "c", status: "confirmed", evidence: "same-day delivery" },
        ],
      },
    } as never;
    expect(findUnverifiedEvidence(project)).toEqual([{ requirementId: "r2", quote: "same-day delivery", sourceId: "request" }]);
  });
});

describe("job queue", () => {
  it("only leases due, unleased runs", () => {
    const now = "2026-12-11T10:00:00.000Z";
    expect(isDue({ status: "active", nextRunAt: now, leaseUntil: null }, now)).toBe(true);
    expect(isDue({ status: "waiting_on_client", nextRunAt: "2026-12-11T09:00:00.000Z", leaseUntil: "2026-12-11T09:59:00.000Z" }, now)).toBe(true);
    expect(isDue({ status: "active", nextRunAt: now, leaseUntil: "2026-12-11T10:01:00.000Z" }, now)).toBe(false);
    expect(isDue({ status: "awaiting_approval", nextRunAt: now, leaseUntil: null }, now)).toBe(false);
    expect(isDue({ status: "active", nextRunAt: null, leaseUntil: null }, now)).toBe(false);
    expect(isDue({ status: "active", nextRunAt: "2026-12-11T10:05:00.000Z", leaseUntil: null }, now)).toBe(false);
  });

  it("drains jobs, releases each one and keeps going after a failure", async () => {
    const jobs = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const released: string[] = [];
    const result = await drainQueue({
      lease: async () => jobs.shift() ?? null,
      release: async (j) => {
        released.push(j.id);
      },
      handle: async (j) => {
        if (j.id === "b") throw new Error("boom");
      },
      maxJobs: 10,
      deadlineMs: 10_000,
    });
    expect(result).toEqual({ processed: 2, failed: 1, stoppedEarly: false });
    expect(released).toEqual(["a", "b", "c"]);
  });
});

describe("server apply helper", () => {
  it("retries on a version conflict and keeps the other writer's change", async () => {
    const repo = new MemoryProjectRepository();
    const project = { ...createEmptyProject("p"), id: "p1" };
    repo.seed("u", project);
    let first = true;
    const result = await applyWithRetry(repo, "u", "p1", (p) => {
      if (first) {
        first = false;
        // Someone else saves between our read and our write.
        void repo.put("u", { ...p, description: "edited by the owner" }, 1);
      }
      return { ...p, name: "renamed by the agent" };
    });
    expect(result).toMatchObject({ ok: true, attempts: 2 });
    const stored = await repo.get("u", "p1");
    expect(stored?.project).toMatchObject({ name: "renamed by the agent", description: "edited by the owner" });
  });
});

describe("audit", () => {
  it("hashes prompts and exports a CSV in sequence order", () => {
    expect(promptHash("a", "b")).toMatch(/^[a-f0-9]{64}$/);
    expect(promptHash("a", "b")).not.toBe(promptHash("ab", ""));
    const events = [
      { runId: "r", seq: 2, at: "2", type: "triage", actor: "agent", summary: 'say "hi", ok' },
      { runId: "r", seq: 1, at: "1", type: "run_started", actor: "user", summary: "Started" },
    ] as AgentEvent[];
    const csv = eventsToCsv(events).split("\n");
    expect(csv[1].startsWith("r,1,")).toBe(true);
    expect(csv[2]).toContain('"say ""hi"", ok"');
  });
});
