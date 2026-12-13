import { NextRequest, NextResponse } from "next/server";
import { requireUser, withDatabase } from "@/lib/auth/request";
import { gmailRedirectUri, isGmailSendEnabled, isGoogleOAuthConfigured } from "@/lib/email/gmail-config";
import { mobileGmailState, openGmailSession } from "@/lib/email/gmail-session";
import { NO_STORE } from "@/lib/mobile/projects";
import { deleteGmailConnection, getGmailConnection, saveGmailConnection } from "@/lib/db/gmail";

/** Header the app sends its sealed Gmail connection in. The app keeps it; the server never stores it. */
const GMAIL_HEADER = "x-gmail-session";

/** Whether Gmail sending is on, and whether the connection the app holds belongs to this account. */
export async function GET(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request);
    if (guard.error) return guard.error;
    const enabled = isGmailSendEnabled() && isGoogleOAuthConfigured();
    const held = enabled ? openGmailSession(request.headers.get(GMAIL_HEADER) ?? undefined, guard.user.id) : null;
    // A connection made before the server kept one: keep it now, so the agent can send from it.
    if (held && !(await getGmailConnection(guard.user.id))) await saveGmailConnection(held);
    const connected = Boolean(held);
    return NextResponse.json({ enabled, connected }, { headers: NO_STORE });
  });
}

/** Starts connecting Gmail: returns Google's consent page, which ends back in the app. */
export async function POST(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!isGmailSendEnabled() || !isGoogleOAuthConfigured() || !clientId) {
      return NextResponse.json({ error: "Sending through Gmail is not available on this server." }, { status: 503 });
    }
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: gmailRedirectUri(),
      response_type: "code",
      scope: "https://www.googleapis.com/auth/gmail.send",
      access_type: "offline",
      prompt: "consent",
      state: mobileGmailState(guard.user.id),
    });
    return NextResponse.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` }, { headers: NO_STORE });
  });
}

/** Disconnects Gmail for this account, so the agent stops sending from it. */
export async function DELETE(request: NextRequest) {
  return withDatabase(async () => {
    const guard = await requireUser(request, { write: true });
    if (guard.error) return guard.error;
    await deleteGmailConnection(guard.user.id);
    return NextResponse.json({ disconnected: true }, { headers: NO_STORE });
  });
}
