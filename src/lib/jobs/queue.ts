/**
 * A small job queue on top of the agent_runs collection. A run is a job when it is active or
 * waiting on the client and its `nextRunAt` has come. A worker leases it (sets leaseOwner and
 * leaseUntil in one atomic findOneAndUpdate), runs one step and releases it. A crashed worker's
 * lease simply expires, so another worker picks the run up. Times are ISO strings, which sort
 * the same way as the instants they name.
 */

export const QUEUE_STATUSES = ["active", "waiting_on_client"] as const;

/** The Mongo filter for runs that are due and not leased by a live worker. */
export function dueFilter(now: string) {
  return {
    status: { $in: [...QUEUE_STATUSES] },
    nextRunAt: { $ne: null, $lte: now },
    $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }],
  };
}

export function leaseUpdate(owner: string, now: string, leaseMs: number) {
  return { $set: { leaseOwner: owner, leaseUntil: new Date(Date.parse(now) + leaseMs).toISOString() } };
}

export const releaseUpdate = { $set: { leaseOwner: null, leaseUntil: null } };

/** The same test as `dueFilter`, for the in-memory store and for tests. */
export function isDue(
  run: { status: string; nextRunAt: string | null; leaseUntil: string | null },
  now: string
): boolean {
  return (
    (QUEUE_STATUSES as readonly string[]).includes(run.status) &&
    run.nextRunAt !== null &&
    run.nextRunAt <= now &&
    (run.leaseUntil === null || run.leaseUntil < now)
  );
}

export interface DrainResult {
  processed: number;
  failed: number;
  stoppedEarly: boolean;
}

/**
 * Leases and runs due jobs one at a time until none are due, `maxJobs` is reached or the
 * time budget runs out. Each job is released even when its handler throws.
 */
export async function drainQueue<J extends { id: string }>(options: {
  lease: () => Promise<J | null>;
  release: (job: J) => Promise<void>;
  handle: (job: J) => Promise<void>;
  maxJobs: number;
  deadlineMs: number;
  clock?: () => number;
  onError?: (job: J, error: unknown) => void;
}): Promise<DrainResult> {
  const clock = options.clock ?? Date.now;
  const stopAt = clock() + options.deadlineMs;
  let processed = 0;
  let failed = 0;
  while (processed + failed < options.maxJobs) {
    if (clock() >= stopAt) return { processed, failed, stoppedEarly: true };
    const job = await options.lease();
    if (!job) return { processed, failed, stoppedEarly: false };
    try {
      await options.handle(job);
      processed++;
    } catch (error) {
      failed++;
      options.onError?.(job, error);
    } finally {
      await options.release(job);
    }
  }
  return { processed, failed, stoppedEarly: true };
}
