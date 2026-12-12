import "server-only";
import crypto from "crypto";
import type { z } from "zod";
import { getShareRecord, getShareTtlSeconds, saveSharedReview, type SharedReviewPayload } from "./store";
import { CreateShareSchema, hashOwnerKey, newOwnerKey, ownerKeyMatches } from "./schema";
import { buildPublishedPayload } from "./review-update";

export type CreateShareInput = z.infer<typeof CreateShareSchema>;

export type CreateShareResult =
  | { ok: true; token: string; ownerKey: string; reviewPath: string; sharedAt: string; expiresAt: string }
  | { ok: false; status: 403; code: "NOT_OWNER"; error: string };

/**
 * Creates a client review link, or updates the caller's existing one. Shared by the web
 * (POST /api/share) and the Android app (POST /api/mobile/projects/[id]/review-link).
 *
 * Updating an existing link needs proof of ownership: the owner key handed out when it
 * was created, or the signed-in account that created it. Anyone else holding the link
 * (the client) can only answer, approve and comment through PATCH /api/share/[token].
 */
export async function createOrUpdateShare(data: CreateShareInput, ownerId: string | undefined): Promise<CreateShareResult> {
  let previous: SharedReviewPayload | null = null;
  let token: string | null = null;
  if (data.existingToken) {
    const record = await getShareRecord(data.existingToken);
    if (record) {
      const isOwner =
        ownerKeyMatches(data.ownerKey, record.ownerKeyHash) || Boolean(ownerId && record.ownerId && record.ownerId === ownerId);
      if (record.ownerKeyHash || record.ownerId) {
        if (!isOwner) {
          return { ok: false, status: 403, code: "NOT_OWNER", error: "Only the person who shared this link can update it." };
        }
        token = data.existingToken;
      }
      // Links created before owner keys existed get a fresh token; earlier client input is carried over.
      previous = record.payload;
    }
  }
  token ??= crypto.randomBytes(24).toString("hex");

  const ownerKey = data.ownerKey && token === data.existingToken ? data.ownerKey : newOwnerKey();

  const payload = buildPublishedPayload(data, token, previous);

  await saveSharedReview(payload, { ownerId, ownerKeyHash: hashOwnerKey(ownerKey), extendExpiry: true });
  return {
    ok: true,
    token,
    ownerKey,
    reviewPath: `/review/${token}`,
    sharedAt: payload.sharedAt,
    expiresAt: new Date(Date.now() + getShareTtlSeconds() * 1000).toISOString(),
  };
}
