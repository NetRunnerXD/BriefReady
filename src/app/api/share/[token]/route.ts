import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/server";
import { guardJsonRequest, isForeignOrigin } from "@/lib/security/guard";
import { deleteSharedReview, getShareRecord, saveSharedReview } from "@/lib/share/store";
import { MAX_REVIEW_UPDATE_BYTES, ownerKeyMatches, UpdateReviewSchema } from "@/lib/share/schema";
import { applyReviewUpdate } from "@/lib/share/review-update";

const PRIVATE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const TOKEN = /^[a-f0-9]{32,64}$/;

type Context = { params: Promise<{ token: string }> };

function notFound() {
  return NextResponse.json({ error: "Share link not found or expired.", code: "NOT_FOUND" }, { status: 404, headers: PRIVATE });
}

export async function GET(_request: NextRequest, context: Context) {
  const { token } = await context.params;
  if (!TOKEN.test(token)) {
    return NextResponse.json({ error: "This link is incomplete or mistyped.", code: "INVALID_TOKEN" }, { status: 400, headers: PRIVATE });
  }
  const record = await getShareRecord(token);
  if (!record) return notFound();
  return NextResponse.json({ ...record.payload, expiresAt: record.expiresAt.toISOString() }, { headers: PRIVATE });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { token } = await context.params;
  if (!TOKEN.test(token)) {
    return NextResponse.json({ error: "This link is incomplete or mistyped.", code: "INVALID_TOKEN" }, { status: 400, headers: PRIVATE });
  }
  const guard = await guardJsonRequest(request, { scope: "review_write", maxBytes: MAX_REVIEW_UPDATE_BYTES });
  if (!guard.ok) return guard.response;
  try {
    const record = await getShareRecord(token);
    if (!record) return notFound();
    const existing = record.payload;

    const parsed = UpdateReviewSchema.safeParse(guard.body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid review update.", code: "INVALID_INPUT" },
        { status: 400, headers: PRIVATE }
      );
    }

    const applied = applyReviewUpdate(existing, parsed.data);
    if (!applied.ok) {
      return NextResponse.json(
        { error: "This review has reached its comment limit. Contact the sender directly.", code: "COMMENT_LIMIT" },
        { status: 429, headers: PRIVATE }
      );
    }
    const next = applied.next;

    // Client activity never extends the link's life; only the sharer can.
    await saveSharedReview(next, { extendExpiry: false });
    return NextResponse.json({ ...next, expiresAt: record.expiresAt.toISOString() }, { headers: PRIVATE });
  } finally {
    await guard.release();
  }
}

/** Revokes the link. Needs the owner key (X-Share-Owner-Key header) or the signed-in account that shared it. */
export async function DELETE(request: NextRequest, context: Context) {
  const { token } = await context.params;
  if (!TOKEN.test(token)) {
    return NextResponse.json({ error: "This link is incomplete or mistyped.", code: "INVALID_TOKEN" }, { status: 400, headers: PRIVATE });
  }
  if (isForeignOrigin(request)) {
    return NextResponse.json({ error: "Request blocked.", code: "FORBIDDEN_ORIGIN" }, { status: 403, headers: PRIVATE });
  }
  const record = await getShareRecord(token);
  if (!record) return NextResponse.json({ revoked: true }, { headers: PRIVATE });
  const owner = await getSessionUser(request.headers);
  const isOwner =
    ownerKeyMatches(request.headers.get("x-share-owner-key"), record.ownerKeyHash) ||
    Boolean(owner && record.ownerId && record.ownerId === owner.id);
  if (!isOwner) {
    return NextResponse.json({ error: "Only the person who shared this link can revoke it.", code: "NOT_OWNER" }, { status: 403, headers: PRIVATE });
  }
  await deleteSharedReview(token);
  return NextResponse.json({ revoked: true }, { headers: PRIVATE });
}
