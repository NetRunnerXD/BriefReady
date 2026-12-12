import type { AgentRun, AgentState, AutonomyLevel } from "@/types/agent";

/** Plain words for where the run is, for the status chip and the panel. */
export const STATE_LABELS: Record<AgentState, string> = {
  received: "Starting",
  triaged: "Reading the request",
  analyzed: "Drafting questions",
  questions_drafted: "Questions ready for you",
  waiting_on_client: "Waiting on the client",
  reply_ingested: "Reading the client's answers",
  brief_updated: "Checking the brief",
  signoff_drafted: "Sign-off request ready for you",
  ready_for_signoff: "Waiting for sign-off",
  outputs_built: "Building the outputs",
  done: "Done",
  failed: "Stopped",
  cancelled: "Cancelled",
};

export type ChipTone = "active" | "attention" | "waiting" | "done" | "off";

export function runChip(run: Pick<AgentRun, "state" | "status"> | null, pendingApprovals: number): { label: string; tone: ChipTone } {
  if (!run) return { label: "Agent off", tone: "off" };
  if (pendingApprovals > 0 || run.status === "awaiting_approval") {
    return { label: pendingApprovals > 1 ? `${pendingApprovals} approvals waiting` : "Needs your approval", tone: "attention" };
  }
  switch (run.status) {
    case "paused":
      return { label: "Agent paused", tone: "attention" };
    case "waiting_on_client":
      return { label: STATE_LABELS[run.state], tone: "waiting" };
    case "completed":
      return { label: "Agent done", tone: "done" };
    case "failed":
      return { label: "Agent stopped", tone: "off" };
    case "cancelled":
      return { label: "Agent off", tone: "off" };
    default:
      return { label: `Agent: ${STATE_LABELS[run.state].toLowerCase()}`, tone: "active" };
  }
}

export const LEVELS: Array<{ level: AutonomyLevel; name: string; detail: string; locked: boolean }> = [
  { level: "L0", name: "Observe", detail: "Drafts each step for you to see. Takes no action.", locked: false },
  { level: "L1", name: "Approve each step", detail: "Sends and changes nothing until you approve it.", locked: false },
  { level: "L2", name: "Routine steps", detail: "Sends reminders on its own. You approve the rest.", locked: false },
  { level: "L3", name: "Full loop", detail: "Also sends follow-up questions. First email, sign-off and brief changes wait for you.", locked: false },
];
