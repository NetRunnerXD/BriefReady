import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { SendEmailSchema } from "@/lib/email/gmail-send";
import { isManualSendAvailable, sendAsUser } from "@/lib/email/manual-send";
import { NO_STORE } from "@/lib/mobile/projects";
import { guardJsonRequest } from "@/lib/security/guard";

/** Whether this server can send the client email for the app. */
export async function GET(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request);
    if (guard.error) return guard.error;
    return NextResponse.json({ available: isManualSendAvailable() }, { headers: NO_STORE });
  });
}

/** Sends the email the user confirmed in the app, from BriefReady's address under their name. */
export async function POST(request: NextRequest) {
  if (!isManualSendAvailable()) {
    return NextResponse.json({ error: "Email isn't set up on this server. Open it in your mail app instead." }, { status: 503 });
  }
  const guard = await guardJsonRequest(request, { scope: "email", maxBytes: 64 * 1024 });
  if (!guard.ok) return guard.response;
  try {
    return await withDatabase(async () => {
      const auth = await requireUser(request, { write: true });
      if (auth.error) return auth.error;
      const parsed = SendEmailSchema.safeParse(guard.body);
      if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid email request." }, { status: 400 });
      }
      const result = await sendAsUser(auth.user, parsed.data);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ status: "sent", messageId: result.messageId, sentAt: result.sentAt }, { headers: NO_STORE });
    });
  } finally {
    await guard.release();
  }
}
