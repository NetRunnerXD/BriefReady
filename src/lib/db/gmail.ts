import "server-only";
import { getDb } from "./client";
import { openGmailSession, sealGmailSession, type GmailSession } from "@/lib/email/gmail-session";

/**
 * Each account's connected Gmail, kept encrypted so the agent can send from it while no one
 * is signed in. One document per account in `gmail_connections`.
 */
interface GmailDoc {
  _id: string;
  sealed: string;
  updatedAt: string;
}

const col = () => getDb().collection<GmailDoc>("gmail_connections");

export async function saveGmailConnection(session: GmailSession): Promise<void> {
  await col().updateOne(
    { _id: session.userId },
    { $set: { sealed: sealGmailSession(session), updatedAt: new Date().toISOString() } },
    { upsert: true }
  );
}

export async function getGmailConnection(userId: string): Promise<GmailSession | null> {
  const doc = await col().findOne({ _id: userId });
  return doc ? openGmailSession(doc.sealed, userId) : null;
}

export async function deleteGmailConnection(userId: string): Promise<void> {
  await col().deleteOne({ _id: userId });
}
