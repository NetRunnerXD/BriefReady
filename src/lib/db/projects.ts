import "server-only";
import type { WorkspaceProject } from "@/types/project";
import { ensureIndexes, getDb } from "./client";

/** One project as stored for one user. `projectId` is the project's own UUID. */
interface ProjectDoc {
  userId: string;
  projectId: string;
  name: string;
  version: number;
  updatedAt: string;
  savedAt: Date;
  data: WorkspaceProject;
}

export interface ProjectSummary {
  id: string;
  name: string;
  version: number;
  updatedAt: string;
}

export interface StoredProject {
  project: WorkspaceProject;
  version: number;
}

export type PutResult =
  | { ok: true; version: number }
  | { ok: false; conflict: StoredProject | null };

async function projects() {
  await ensureIndexes();
  return getDb().collection<ProjectDoc>("projects");
}

export async function listProjects(userId: string): Promise<ProjectSummary[]> {
  const col = await projects();
  const docs = await col
    .find({ userId }, { projection: { projectId: 1, name: 1, version: 1, updatedAt: 1 } })
    .sort({ updatedAt: -1 })
    .toArray();
  return docs.map((d) => ({ id: d.projectId, name: d.name, version: d.version, updatedAt: d.updatedAt }));
}

/**
 * The parts of each project the Android app's list needs (status, counts, client review),
 * without loading request text, history or versions.
 */
export async function listProjectDigests(userId: string, limit = 200): Promise<WorkspaceProject[]> {
  const col = await projects();
  const docs = await col
    .find(
      { userId },
      {
        projection: {
          projectId: 1,
          name: 1,
          updatedAt: 1,
          "data.id": 1,
          "data.name": 1,
          "data.description": 1,
          "data.status": 1,
          "data.createdAt": 1,
          "data.updatedAt": 1,
          "data.editableBrief.projectTitle": 1,
          "data.analysis.requirements.id": 1,
          "data.analysis.requirements.title": 1,
          "data.analysis.requirements.status": 1,
          "data.analysis.clarificationQuestions.id": 1,
          "data.questionStates": 1,
          "data.shareToken": 1,
          "data.clientReview": 1,
        },
      }
    )
    .sort({ updatedAt: -1 })
    .limit(limit)
    .toArray();
  return docs.map((d) => ({ ...(d.data as WorkspaceProject), id: d.projectId, name: d.data?.name ?? d.name }));
}

export async function getProject(userId: string, projectId: string): Promise<StoredProject | null> {
  const col = await projects();
  const doc = await col.findOne({ userId, projectId });
  return doc ? { project: doc.data, version: doc.version } : null;
}

/**
 * Writes a project if the server still holds `baseVersion` (0 means "create").
 * Otherwise returns the server's copy so the caller can resolve the conflict.
 */
export async function putProject(userId: string, project: WorkspaceProject, baseVersion: number): Promise<PutResult> {
  const col = await projects();
  const fields = {
    name: project.name,
    updatedAt: project.updatedAt,
    savedAt: new Date(),
    data: project,
  };

  if (baseVersion === 0) {
    try {
      await col.insertOne({ userId, projectId: project.id, version: 1, ...fields });
      return { ok: true, version: 1 };
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      return { ok: false, conflict: await getProject(userId, project.id) };
    }
  }

  const updated = await col.findOneAndUpdate(
    { userId, projectId: project.id, version: baseVersion },
    { $set: fields, $inc: { version: 1 } },
    { returnDocument: "after", projection: { version: 1 } }
  );
  if (updated) return { ok: true, version: updated.version };
  return { ok: false, conflict: await getProject(userId, project.id) };
}

export async function deleteProject(userId: string, projectId: string): Promise<boolean> {
  const col = await projects();
  const res = await col.deleteOne({ userId, projectId });
  return res.deletedCount > 0;
}

/**
 * Moves browser projects into the account. A project the account already holds is
 * left alone and reported back, so nothing on the server is overwritten.
 */
export async function importProjects(
  userId: string,
  list: WorkspaceProject[]
): Promise<{ imported: Record<string, number>; existing: string[] }> {
  const col = await projects();
  const imported: Record<string, number> = {};
  const existing: string[] = [];
  for (const project of list) {
    try {
      await col.insertOne({
        userId,
        projectId: project.id,
        name: project.name,
        version: 1,
        updatedAt: project.updatedAt,
        savedAt: new Date(),
        data: project,
      });
      imported[project.id] = 1;
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      existing.push(project.id);
    }
  }
  return { imported, existing };
}

/** Everything stored for a user, for the data export. */
export async function exportUserData(userId: string) {
  await ensureIndexes();
  const db = getDb();
  const [projectDocs, shareDocs] = await Promise.all([
    db.collection<ProjectDoc>("projects").find({ userId }).sort({ updatedAt: -1 }).toArray(),
    db.collection("shareReviews").find({ ownerId: userId }).toArray(),
  ]);
  return {
    projects: projectDocs.map((d) => ({ version: d.version, savedAt: d.savedAt.toISOString(), project: d.data })),
    reviewLinks: shareDocs.map((d) => ({ token: d._id, expiresAt: d.expiresAt, review: d.payload })),
  };
}

/** Removes a user's projects and review links. Better Auth removes the account itself. */
export async function deleteAllUserData(userId: string): Promise<void> {
  const db = getDb();
  await Promise.all([
    db.collection("projects").deleteMany({ userId }),
    db.collection("shareReviews").deleteMany({ ownerId: userId }),
    db.collection("gmail_connections").deleteOne({ _id: userId as never }),
  ]);
}
