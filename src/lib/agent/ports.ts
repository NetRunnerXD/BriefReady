import type { AgentEvent, AgentPolicy, AgentRun, Approval, ApprovalStatus } from "@/types/agent";
import type { AnalysisResult } from "@/types/analysis";
import type { ProjectRepository } from "@/lib/projects/workspace-actions";
import type { SharedReviewPayload } from "@/lib/share/store";
import type { WorkspaceProject } from "@/types/project";

/**
 * What the agent needs from the outside world. The app wires these to MongoDB, the share
 * store, the analyzer and Resend (src/lib/agent/server.ts); tests use in-memory versions.
 */
export interface AgentStore {
  /** Fails when the project already has an open run. */
  createRun(run: AgentRun): Promise<{ ok: true } | { ok: false; existing: AgentRun | null }>;
  getRun(userId: string, runId: string): Promise<AgentRun | null>;
  findOpenRun(userId: string, projectId: string): Promise<AgentRun | null>;
  listRuns(userId: string, options?: { projectId?: string; open?: boolean; limit?: number }): Promise<AgentRun[]>;
  /**
   * Writes the run if its version still matches, and bumps the version. Never writes
   * `eventSeq` (the event log owns it). Returns null on a version conflict.
   */
  saveRun(run: AgentRun, expectedVersion: number): Promise<AgentRun | null>;
  /**
   * Leases one due run (status active or waiting_on_client, nextRunAt reached, lease free or
   * expired). With `runId`, only that run.
   */
  leaseNext(owner: string, now: string, leaseMs: number, runId?: string): Promise<AgentRun | null>;
  releaseLease(runId: string, owner: string): Promise<void>;

  /** Append-only. Assigns the next per-run sequence number. */
  appendEvent(event: Omit<AgentEvent, "id" | "seq">): Promise<AgentEvent>;
  listEvents(
    userId: string,
    options?: { projectId?: string; runId?: string; limit?: number; afterSeq?: number }
  ): Promise<AgentEvent[]>;

  createApproval(approval: Approval): Promise<void>;
  getApproval(userId: string, id: string): Promise<Approval | null>;
  listApprovals(userId: string, options?: { projectId?: string; status?: ApprovalStatus; limit?: number }): Promise<Approval[]>;
  /** Moves an approval from `from` to the patch's status; null if someone else moved it first. */
  transitionApproval(id: string, from: ApprovalStatus, patch: Partial<Approval>): Promise<Approval | null>;
  /** Pending approvals past their expiry. */
  listExpiredApprovals(now: string, limit?: number): Promise<Approval[]>;

  getPolicy(userId: string, projectId: string): Promise<AgentPolicy | null>;
  putPolicy(policy: AgentPolicy): Promise<void>;
  /** Live sends recorded for the account since `since` (for the daily cap). */
  countSendsSince(userId: string, since: string): Promise<number>;
  recordSend(entry: { userId: string; projectId: string; runId: string; approvalId: string; at: string; to: string }): Promise<void>;
}

export interface ShareSnapshot {
  payload: SharedReviewPayload;
  expiresAt: string;
}

export interface ShareGateway {
  get(token: string): Promise<ShareSnapshot | null>;
  /**
   * Creates or refreshes the project's review link as the signed-in owner. Earlier client
   * input on the link is kept. Returns the token and the owner key to store on the project.
   */
  publish(userId: string, project: WorkspaceProject): Promise<{ token: string; ownerKey: string; expiresAt: string }>;
}

export interface OutgoingMail {
  /** The account the agent is sending for; its connected Gmail is used when there is one. */
  userId: string;
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
  idempotencyKey: string;
}

export interface Mailer {
  /** "live" when mail can leave the server; a send may still come back "dry_run" for one account. */
  readonly mode: "live" | "dry_run";
  send(mail: OutgoingMail): Promise<{ ok: true; id?: string; mode?: "live" | "dry_run" } | { ok: false; reason: string }>;
}

export interface AnalyzerCall {
  result: AnalysisResult;
  usage?: { inputTokens: number; outputTokens: number };
  prompt: { system: string; user: string };
}

export type Analyzer = (requestText: string) => Promise<AnalyzerCall>;

export interface AgentDeps {
  store: AgentStore;
  projects: ProjectRepository;
  share: ShareGateway;
  mailer: Mailer;
  analyze: Analyzer;
  /**
   * Rewrites a requirement to include the client's requested change. Optional: without it, or
   * when it returns null, the change is added to the description in the client's words.
   */
  rewriteRequirement?: (input: { title: string; before: string; change: string }) => Promise<string | null>;
  /** ISO time; injectable for tests. */
  now: () => string;
  /** Absolute base URL for review links in emails (NEXT_PUBLIC_APP_URL). */
  appUrl: string;
  env?: Record<string, string | undefined>;
}
