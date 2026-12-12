import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/server";
import { guardJsonRequest } from "@/lib/security/guard";
import { getShareRecord, getShareTtlSeconds, saveSharedReview, SharedReviewPayload } from "@/lib/share/store";
import { CreateShareSchema, hashOwnerKey, MAX_SHARE_BYTES, newOwnerKey, ownerKeyMatches } from "@/lib/share/schema";
import { buildPublishedPayload } from "@/lib/share/review-update";

export async function POST(request: NextRequest) {
  const guard = await guardJsonRequest(request, { scope: "share_write", maxBytes: MAX_SHARE_BYTES });
  if (!guard.ok) return guard.response;
  try {
    const parsed = CreateShareSchema.safeParse(guard.body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "The review snapshot is invalid or too large.", code: "INVALID_INPUT" },
        { status: 400 }
      );
    }
    const data = parsed.data;
    const owner = await getSessionUser(request.headers);

    // Updating an existing link needs proof of ownership: the owner key handed out when it
    // was created, or the signed-in account that created it. Anyone else holding the link
    // (the client) can only answer, approve and comment through PATCH /api/share/[token].
    let previous: SharedReviewPayload | null = null;
    let token: string | null = null;
    if (data.existingToken) {
      const record = await getShareRecord(data.existingToken);
      if (record) {
        const isOwner =
          ownerKeyMatches(data.ownerKey, record.ownerKeyHash) || Boolean(owner && record.ownerId && record.ownerId === owner.id);
        if (record.ownerKeyHash || record.ownerId) {
          if (!isOwner) {
            return NextResponse.json({ error: "Only the person who shared this link can update it.", code: "NOT_OWNER" }, { status: 403 });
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

    await saveSharedReview(payload, { ownerId: owner?.id, ownerKeyHash: hashOwnerKey(ownerKey), extendExpiry: true });
    return NextResponse.json(
      {
        token,
        ownerKey,
        reviewPath: `/review/${token}`,
        sharedAt: payload.sharedAt,
        expiresAt: new Date(Date.now() + getShareTtlSeconds() * 1000).toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    await guard.release();
  }
}
