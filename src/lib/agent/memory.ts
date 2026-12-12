import type { AgentEvent, AgentPolicy, AgentRun, Approval } from "@/types/agent";
import type { WorkspaceProject } from "@/types/project";
import type { ProjectRepository } from "@/lib/projects/workspace-actions";
import type { SharedReviewPayload } from "@/lib/share/store";
import { buildSharePayload } from "@/lib/share/payload";
import { buildPublishedPayload } from "@/lib/share/review-update";
import { CreateShareSchema } from "@/lib/share/schema";
import { projectDisplayName } from "@/lib/projects/display-name";
import { isDue } from "@/lib/jobs/queue";
import type { AgentStore, Mailer, OutgoingMail, ShareGateway, ShareSnapshot } from "./ports";

const clone = <T>(value: T): T => structuredClone(value);

/** In-memory agent store with the same rules as the MongoDB one. Used by tests and local runs. */
export class MemoryAgentStore implements AgentStore {
  runs = new Map<string, AgentRun>();
  events: AgentEvent[] = [];
  approvals = new Map<string, Approval>();
  policies = new Map<string, AgentPolicy>();
  sends: Array<{ userId: string; projectId: string; runId: string; approvalId: string; at: string; to: string }> = [];

  async createRun(run: AgentRun) {
    const existing = [...this.runs.values()].find((r) => r.userId === run.userId && r.projectId === run.projectId && r.open);
    if (existing) return { ok: false as const, existing: clone(existing) };
    this.runs.set(run.id, clone(run));
    return { ok: true as const };
  }
  async getRun(userId: string, runId: string) {
    const run = this.runs.get(runId);
    return run && run.userId === userId ? clone(run) : null;
  }
  async findOpenRun(userId: string, projectId: string) {
    const run = [...this.runs.values()].find((r) => r.userId === userId && r.projectId === projectId && r.open);
    return run ? clone(run) : null;
  }
  async listRuns(userId: string, options: { projectId?: string; open?: boolean; limit?: number } = {}) {
    return [...this.runs.values()]
      .filter(
        (r) =>
          r.userId === userId &&
          (!options.projectId || r.projectId === options.projectId) &&
          (options.open === undefined || r.open === options.open)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, options.limit ?? 50)
      .map(clone);
  }
  async saveRun(run: AgentRun, expectedVersion: number) {
    const current = this.runs.get(run.id);
    if (!current || current.version !== expectedVersion) return null;
    // Like the Mongo store: the event log owns eventSeq and the queue owns the lease.
    const next = {
      ...clone(run),
      version: expectedVersion + 1,
      eventSeq: current.eventSeq,
      leaseOwner: current.leaseOwner,
      leaseUntil: current.leaseUntil,
    };
    this.runs.set(run.id, next);
    return clone(next);
  }
  async leaseNext(owner: string, now: string, leaseMs: number, runId?: string) {
    const due = [...this.runs.values()]
      .filter((r) => isDue(r, now) && (!runId || r.id === runId))
      .sort((a, b) => (a.nextRunAt ?? "").localeCompare(b.nextRunAt ?? ""))[0];
    if (!due) return null;
    due.leaseOwner = owner;
    due.leaseUntil = new Date(Date.parse(now) + leaseMs).toISOString();
    return clone(due);
  }
  async releaseLease(runId: string, owner: string) {
    const run = this.runs.get(runId);
    if (run && run.leaseOwner === owner) {
      run.leaseOwner = null;
      run.leaseUntil = null;
    }
  }
  async appendEvent(event: Omit<AgentEvent, "id" | "seq">) {
    const run = this.runs.get(event.runId);
    const seq = (run?.eventSeq ?? 0) + 1;
    if (run) run.eventSeq = seq;
    const stored: AgentEvent = { ...clone(event), id: crypto.randomUUID(), seq };
    this.events.push(stored);
    return clone(stored);
  }
  async listEvents(userId: string, options: { projectId?: string; runId?: string; limit?: number; afterSeq?: number } = {}) {
    return this.events
      .filter(
        (e) =>
          e.userId === userId &&
          (!options.projectId || e.projectId === options.projectId) &&
          (!options.runId || e.runId === options.runId) &&
          (options.afterSeq === undefined || e.seq > options.afterSeq)
      )
      .sort((a, b) => (a.runId === b.runId ? a.seq - b.seq : a.at.localeCompare(b.at)))
      .slice(-(options.limit ?? 200))
      .map(clone);
  }
  async createApproval(approval: Approval) {
    this.approvals.set(approval.id, clone(approval));
  }
  async getApproval(userId: string, id: string) {
    const a = this.approvals.get(id);
    return a && a.userId === userId ? clone(a) : null;
  }
  async listApprovals(userId: string, options: { projectId?: string; status?: Approval["status"]; limit?: number } = {}) {
    return [...this.approvals.values()]
      .filter(
        (a) =>
          a.userId === userId &&
          (!options.projectId || a.projectId === options.projectId) &&
          (!options.status || a.status === options.status)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, options.limit ?? 50)
      .map(clone);
  }
  async transitionApproval(id: string, from: Approval["status"], patch: Partial<Approval>) {
    const a = this.approvals.get(id);
    if (!a || a.status !== from) return null;
    const next = { ...a, ...clone(patch) };
    this.approvals.set(id, next);
    return clone(next);
  }
  async listExpiredApprovals(now: string, limit = 50) {
    return [...this.approvals.values()].filter((a) => a.status === "pending" && a.expiresAt <= now).slice(0, limit).map(clone);
  }
  async getPolicy(userId: string, projectId: string) {
    const p = this.policies.get(`${userId}:${projectId}`);
    return p ? clone(p) : null;
  }
  async putPolicy(policy: AgentPolicy) {
    this.policies.set(`${policy.userId}:${policy.projectId}`, clone(policy));
  }
  async countSendsSince(userId: string, since: string) {
    return this.sends.filter((s) => s.userId === userId && s.at >= since).length;
  }
  async recordSend(entry: { userId: string; projectId: string; runId: string; approvalId: string; at: string; to: string }) {
    this.sends.push({ ...entry });
  }
}

/** In-memory project storage with the same optimistic versions as db/projects.ts. */
export class MemoryProjectRepository implements ProjectRepository {
  private rows = new Map<string, { project: WorkspaceProject; version: number }>();
  private key = (userId: string, projectId: string) => `${userId}:${projectId}`;

  seed(userId: string, project: WorkspaceProject, version = 1) {
    this.rows.set(this.key(userId, project.id), { project: clone(project), version });
  }
  async get(userId: string, projectId: string) {
    const row = this.rows.get(this.key(userId, projectId));
    return row ? { project: clone(row.project), version: row.version } : null;
  }
  async put(userId: string, project: WorkspaceProject, baseVersion: number) {
    const k = this.key(userId, project.id);
    const row = this.rows.get(k);
    if (row && row.version !== baseVersion) {
      return { ok: false as const, conflict: { project: clone(row.project), version: row.version } };
    }
    const version = (row?.version ?? 0) + 1;
    this.rows.set(k, { project: clone(project), version });
    return { ok: true as const, version };
  }
}

/** In-memory review links. `publish` matches POST /api/share for a signed-in owner. */
export class MemoryShareGateway implements ShareGateway {
  records = new Map<string, { payload: SharedReviewPayload; ownerId: string; expiresAt: string }>();
  constructor(private readonly clock: () => string = () => new Date().toISOString()) {}

  async get(token: string): Promise<ShareSnapshot | null> {
    const r = this.records.get(token);
    if (!r || r.expiresAt <= this.clock()) return null;
    return { payload: clone(r.payload), expiresAt: r.expiresAt };
  }
  async publish(userId: string, project: WorkspaceProject) {
    const existing = project.shareToken ? this.records.get(project.shareToken) : undefined;
    const token = existing && existing.ownerId === userId ? project.shareToken! : crypto.randomUUID().replace(/-/g, "");
    const data = CreateShareSchema.parse({
      projectId: project.id,
      projectName: projectDisplayName(project),
      projectDescription: project.description ?? "",
      status: project.status === "changes_requested" ? "awaiting_review" : project.status,
      ...buildSharePayload(project),
    });
    const now = this.clock();
    const payload = buildPublishedPayload(data, token, existing?.payload ?? null, now);
    const expiresAt = new Date(Date.parse(now) + 14 * 86_400_000).toISOString();
    this.records.set(token, { payload, ownerId: userId, expiresAt });
    return { token, ownerKey: project.shareOwnerKey ?? `memory-${token}`, expiresAt };
  }
  /** Test helper: stores a client submission as PATCH /api/share/[token] would. */
  setPayload(token: string, payload: SharedReviewPayload) {
    const r = this.records.get(token);
    if (r) r.payload = clone(payload);
  }
}

/** Records mail instead of sending it. Every test and every non-live server uses this. */
export class DryRunMailer implements Mailer {
  readonly mode = "dry_run" as const;
  outbox: OutgoingMail[] = [];
  async send(mail: OutgoingMail) {
    this.outbox.push({ ...mail });
    return { ok: true as const, id: `dry-run-${this.outbox.length}` };
  }
}
