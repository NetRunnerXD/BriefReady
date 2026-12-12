import "server-only";
import type { Collection } from "mongodb";
import type { AgentEvent, AgentPolicy, AgentRun, Approval, ApprovalStatus } from "@/types/agent";
import type { AgentStore } from "@/lib/agent/ports";
import { dueFilter, leaseUpdate, releaseUpdate } from "@/lib/jobs/queue";
import { ensureIndexes, getDb } from "./client";

/**
 * MongoDB storage for the agent:
 *  - agent_runs: one document per run; also the job queue (see lib/jobs/queue.ts)
 *  - agent_events: the append-only activity and audit log
 *  - agent_approvals: the approval inbox
 *  - agent_policies: per-project autonomy and send rules
 *  - agent_sends: live emails, for the daily cap
 */
type RunDoc = Omit<AgentRun, "id"> & { _id: string };
type EventDoc = Omit<AgentEvent, "id"> & { _id: string };
type ApprovalDoc = Omit<Approval, "id"> & { _id: string };
type PolicyDoc = AgentPolicy & { _id: string };
interface SendDoc {
  userId: string;
  projectId: string;
  runId: string;
  approvalId: string;
  at: string;
  to: string;
}

async function col<T extends object>(name: string): Promise<Collection<T>> {
  await ensureIndexes();
  return getDb().collection<T>(name);
}

const fromDoc = <T extends { _id: string }>(doc: T) => {
  const { _id, ...rest } = doc;
  return { id: _id, ...rest };
};

/** Fields a run save may write. The event log owns eventSeq; the queue owns the lease. */
function runFields(run: AgentRun) {
  return {
    userId: run.userId,
    projectId: run.projectId,
    owner: run.owner,
    state: run.state,
    status: run.status,
    level: run.level,
    open: run.open,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    nextRunAt: run.nextRunAt,
    facts: run.facts,
    budget: run.budget,
    ...(run.outcome !== undefined ? { outcome: run.outcome } : {}),
    ...(run.error !== undefined ? { error: run.error } : {}),
  };
}

export const mongoAgentStore: AgentStore = {
  async createRun(run) {
    const runs = await col<RunDoc>("agent_runs");
    try {
      const { id, ...rest } = run;
      await runs.insertOne({ _id: id, ...rest });
      return { ok: true };
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      const existing = await runs.findOne({ userId: run.userId, projectId: run.projectId, open: true });
      return { ok: false, existing: existing ? (fromDoc(existing) as AgentRun) : null };
    }
  },

  async getRun(userId, runId) {
    const doc = await (await col<RunDoc>("agent_runs")).findOne({ _id: runId, userId });
    return doc ? (fromDoc(doc) as AgentRun) : null;
  },

  async findOpenRun(userId, projectId) {
    const doc = await (await col<RunDoc>("agent_runs")).findOne({ userId, projectId, open: true });
    return doc ? (fromDoc(doc) as AgentRun) : null;
  },

  async listRuns(userId, options = {}) {
    const docs = await (await col<RunDoc>("agent_runs"))
      .find({
        userId,
        ...(options.projectId ? { projectId: options.projectId } : {}),
        ...(options.open !== undefined ? { open: options.open } : {}),
      })
      .sort({ createdAt: -1 })
      .limit(Math.min(options.limit ?? 50, 200))
      .toArray();
    return docs.map((d) => fromDoc(d) as AgentRun);
  },

  async saveRun(run, expectedVersion) {
    const doc = await (await col<RunDoc>("agent_runs")).findOneAndUpdate(
      { _id: run.id, userId: run.userId, version: expectedVersion },
      { $set: runFields(run), $inc: { version: 1 } },
      { returnDocument: "after" }
    );
    return doc ? (fromDoc(doc) as AgentRun) : null;
  },

  async leaseNext(owner, now, leaseMs, runId) {
    const filter = runId ? { ...dueFilter(now), _id: runId } : dueFilter(now);
    const doc = await (await col<RunDoc>("agent_runs")).findOneAndUpdate(filter, leaseUpdate(owner, now, leaseMs), {
      sort: { nextRunAt: 1 },
      returnDocument: "after",
    });
    return doc ? (fromDoc(doc) as AgentRun) : null;
  },

  async releaseLease(runId, owner) {
    await (await col<RunDoc>("agent_runs")).updateOne({ _id: runId, leaseOwner: owner }, releaseUpdate);
  },

  async appendEvent(event) {
    // The run's counter gives each event the next sequence number, atomically.
    const counter = await (await col<RunDoc>("agent_runs")).findOneAndUpdate(
      { _id: event.runId },
      { $inc: { eventSeq: 1 } },
      { returnDocument: "after", projection: { eventSeq: 1 } }
    );
    const seq = counter?.eventSeq ?? 1;
    const id = crypto.randomUUID();
    await (await col<EventDoc>("agent_events")).insertOne({ _id: id, ...event, seq });
    return { id, ...event, seq };
  },

  async listEvents(userId, options = {}) {
    const filter = {
      userId,
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(options.runId ? { runId: options.runId } : {}),
      ...(options.afterSeq !== undefined ? { seq: { $gt: options.afterSeq } } : {}),
    };
    const limit = Math.min(options.limit ?? 200, 1000);
    const docs = await (await col<EventDoc>("agent_events")).find(filter).sort({ at: -1, seq: -1 }).limit(limit).toArray();
    return docs.reverse().map((d) => fromDoc(d) as AgentEvent);
  },

  async createApproval(approval) {
    const { id, ...rest } = approval;
    await (await col<ApprovalDoc>("agent_approvals")).insertOne({ _id: id, ...rest });
  },

  async getApproval(userId, id) {
    const doc = await (await col<ApprovalDoc>("agent_approvals")).findOne({ _id: id, userId });
    return doc ? (fromDoc(doc) as Approval) : null;
  },

  async listApprovals(userId, options = {}) {
    const docs = await (await col<ApprovalDoc>("agent_approvals"))
      .find({
        userId,
        ...(options.projectId ? { projectId: options.projectId } : {}),
        ...(options.status ? { status: options.status } : {}),
      })
      .sort({ createdAt: -1 })
      .limit(Math.min(options.limit ?? 50, 200))
      .toArray();
    return docs.map((d) => fromDoc(d) as Approval);
  },

  async transitionApproval(id, from: ApprovalStatus, patch) {
    const { id: _ignored, ...rest } = patch;
    void _ignored;
    const set: Record<string, unknown> = {};
    const unset: Record<string, ""> = {};
    for (const [k, v] of Object.entries(rest)) {
      if (v === undefined) unset[k] = "";
      else set[k] = v;
    }
    const doc = await (await col<ApprovalDoc>("agent_approvals")).findOneAndUpdate(
      { _id: id, status: from },
      { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) },
      { returnDocument: "after" }
    );
    return doc ? (fromDoc(doc) as Approval) : null;
  },

  async listExpiredApprovals(now, limit = 50) {
    const docs = await (await col<ApprovalDoc>("agent_approvals"))
      .find({ status: "pending", expiresAt: { $lte: now } })
      .limit(limit)
      .toArray();
    return docs.map((d) => fromDoc(d) as Approval);
  },

  async getPolicy(userId, projectId) {
    const doc = await (await col<PolicyDoc>("agent_policies")).findOne({ _id: `${userId}:${projectId}` });
    if (!doc) return null;
    const { _id, ...policy } = doc;
    void _id;
    return policy;
  },

  async putPolicy(policy) {
    await (await col<PolicyDoc>("agent_policies")).replaceOne(
      { _id: `${policy.userId}:${policy.projectId}` },
      { ...policy },
      { upsert: true }
    );
  },

  async countSendsSince(userId, since) {
    return (await col<SendDoc>("agent_sends")).countDocuments({ userId, at: { $gte: since } });
  },

  async recordSend(entry) {
    await (await col<SendDoc>("agent_sends")).insertOne({ ...entry });
  },
};
