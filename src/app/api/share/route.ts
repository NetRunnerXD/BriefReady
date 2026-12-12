import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/server";
import { guardJsonRequest } from "@/lib/security/guard";
import { createOrUpdateShare } from "@/lib/share/create";
import { CreateShareSchema, MAX_SHARE_BYTES } from "@/lib/share/schema";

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
    const owner = await getSessionUser(request.headers);
    const result = await createOrUpdateShare(parsed.data, owner?.id);
    if (!result.ok) {
      return NextResponse.json({ error: result.error, code: result.code }, { status: result.status });
    }
    const { token, ownerKey, reviewPath, sharedAt, expiresAt } = result;
    return NextResponse.json({ token, ownerKey, reviewPath, sharedAt, expiresAt }, { headers: { "Cache-Control": "no-store" } });
  } finally {
    await guard.release();
  }
}
