import "server-only";
import { MongoClient, type Db } from "mongodb";

/**
 * Accounts and cloud sync exist only when a database is configured. Without
 * MONGODB_URI the app runs exactly as before: projects in the browser, no sign-in.
 */
export function isDatabaseEnabled(): boolean {
  return Boolean(process.env.MONGODB_URI?.trim());
}

interface MongoCache {
  client: MongoClient | null;
  indexes: Promise<void> | null;
}

// Kept on globalThis so dev reloads reuse one connection pool instead of opening a new one per edit.
const globalForMongo = globalThis as typeof globalThis & { __briefreadyMongo?: MongoCache };
const cache: MongoCache = (globalForMongo.__briefreadyMongo ??= { client: null, indexes: null });

export function getMongoClient(): MongoClient {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error("MONGODB_URI is not set.");
  if (!cache.client) {
    cache.client = new MongoClient(uri, {
      appName: "briefready",
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
    });
  }
  return cache.client;
}

/** The database handle. The driver connects on first use. */
export function getDb(): Db {
  return getMongoClient().db(process.env.MONGODB_DB?.trim() || "briefready");
}

/** Creates the indexes once per server process. Safe to run against an existing database. */
export function ensureIndexes(): Promise<void> {
  if (!cache.indexes) {
    const db = getDb();
    cache.indexes = Promise.all([
      // Better Auth indexes its own collections (user, session, account, verification).
      // Expired sessions are only removed when looked up, so also let MongoDB sweep them.
      // Optional: a clash with an index Better Auth adds later mustn't block anything.
      db
        .collection("session")
        .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "briefready_session_ttl" })
        .catch(() => undefined),
      db.collection("projects").createIndex({ userId: 1, projectId: 1 }, { unique: true }),
      db.collection("projects").createIndex({ userId: 1, updatedAt: -1 }),
      db.collection("shareReviews").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection("shareReviews").createIndex({ ownerId: 1 }),
      // Agent: one open run per project, the job queue's scan, and the audit log.
      db
        .collection("agent_runs")
        .createIndex({ userId: 1, projectId: 1 }, { unique: true, partialFilterExpression: { open: true }, name: "agent_one_open_run" }),
      db.collection("agent_runs").createIndex({ status: 1, nextRunAt: 1 }),
      db.collection("agent_runs").createIndex({ userId: 1, createdAt: -1 }),
      db.collection("agent_events").createIndex({ runId: 1, seq: 1 }, { unique: true }),
      db.collection("agent_events").createIndex({ userId: 1, projectId: 1, at: -1 }),
      db.collection("agent_approvals").createIndex({ userId: 1, status: 1, createdAt: -1 }),
      db.collection("agent_approvals").createIndex({ status: 1, expiresAt: 1 }),
      db.collection("agent_sends").createIndex({ userId: 1, at: -1 }),
    ]).then(
      () => undefined,
      (err) => {
        // Let the next request try again rather than caching the failure.
        cache.indexes = null;
        throw err;
      }
    );
  }
  return cache.indexes;
}

export async function pingDatabase(): Promise<boolean> {
  try {
    await getDb().command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}
