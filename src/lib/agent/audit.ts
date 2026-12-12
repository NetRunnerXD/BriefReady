import crypto from "crypto";
import type { AgentEvent, AgentRun } from "@/types/agent";

/** SHA-256 of a prompt, so a run can be audited without storing the prompt text. */
export function promptHash(system: string, user: string): string {
  return crypto.createHash("sha256").update(system).update("\u0000").update(user).digest("hex");
}

export type NewEvent = Omit<AgentEvent, "id" | "seq" | "runId" | "userId" | "projectId" | "at"> & { at?: string };

/** Fills in the run's ids. The store assigns `id` and the per-run `seq` when it appends. */
export function eventFor(
  run: Pick<AgentRun, "id" | "userId" | "projectId" | "state">,
  event: NewEvent,
  now: string
): Omit<AgentEvent, "id" | "seq"> {
  return {
    ...event,
    runId: run.id,
    userId: run.userId,
    projectId: run.projectId,
    at: event.at ?? now,
    state: event.state ?? run.state,
  };
}

/** CSV export of an audit log, oldest first. */
export function eventsToCsv(events: AgentEvent[]): string {
  const header = [
    "runId", "seq", "at", "type", "actor", "state", "summary", "model", "promptHash",
    "latencyMs", "inputTokens", "outputTokens", "costUsd", "approvalId",
  ];
  const cell = (v: unknown) => {
    const s = v === undefined || v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [...events]
    .sort((a, b) => (a.runId === b.runId ? a.seq - b.seq : a.at.localeCompare(b.at)))
    .map((e) =>
      [
        e.runId, e.seq, e.at, e.type, e.actor, e.state, e.summary, e.model, e.promptHash,
        e.latencyMs, e.tokens?.input, e.tokens?.output, e.costUsd, e.approvalId,
      ]
        .map(cell)
        .join(",")
    );
  return [header.join(","), ...rows].join("\n");
}
