import { connection, NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/server";
import { guardJsonRequest } from "@/lib/security/guard";
import { SendEmailSchema } from "@/lib/email/gmail-send";
import { isManualSendAvailable, sendAsUser } from "@/lib/email/manual-send";

/** Whether this server can send the client email, and whether the visitor is signed in to do it. */
export async function GET(request: NextRequest) {
  await connection();
  const available = isManualSendAvailable();
  const user = available ? await getSessionUser(request.headers) : null;
  return NextResponse.json({ available, signedIn: Boolean(user) }, { headers: { "Cache-Control": "no-store" } });
}

/** Sends the email the user confirmed, from BriefReady's address under their name; replies go to them. */
export async function POST(request: NextRequest) {
  if (!isManualSendAvailable()) {
    return NextResponse.json({ error: "Email isn't set up on this server. Copy the email and send it yourself." }, { status: 503 });
  }
  const guard = await guardJsonRequest(request, { scope: "email", maxBytes: 64 * 1024 });
  if (!guard.ok) return guard.response;
  try {
    const user = await getSessionUser(request.headers);
    if (!user) return NextResponse.json({ error: "Sign in to send email." }, { status: 401 });
    const parsed = SendEmailSchema.safeParse(guard.body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid email request." }, { status: 400 });
    }
    const result = await sendAsUser(user, parsed.data);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ status: "sent", messageId: result.messageId, sentAt: result.sentAt });
  } finally {
    await guard.release();
  }
}
