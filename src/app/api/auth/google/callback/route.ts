import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/server";
import { gmailRedirectUri, isGmailSendEnabled } from "@/lib/email/gmail-config";
import {
  GMAIL_SESSION_COOKIE,
  GMAIL_STATE_COOKIE,
  MOBILE_GMAIL_RETURN,
  isMobileGmailState,
  isValidGmailState,
  openMobileGmailState,
  sealGmailSession,
} from "@/lib/email/gmail-session";
import { exchangeGmailCode } from "@/lib/email/gmail-send";
import { saveGmailConnection } from "@/lib/db/gmail";
import { isDatabaseEnabled } from "@/lib/db/client";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const savedState = request.cookies.get(GMAIL_STATE_COOKIE)?.value;

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";

  if (!isGmailSendEnabled()) {
    return NextResponse.redirect(`${baseUrl}/workspace?gmail=not_configured`);
  }

  // Started in the Android app: the sealed state names the account, and the app keeps the tokens.
  if (isMobileGmailState(state)) return mobileCallback(code, state);

  // The connection belongs to the account that started it.
  const user = await getSessionUser(request.headers);
  if (!user) {
    return NextResponse.redirect(`${baseUrl}/signin?next=${encodeURIComponent("/workspace")}`);
  }

  if (!code || !isValidGmailState(savedState, state, user.id)) {
    return NextResponse.redirect(`${baseUrl}/workspace?gmail=error_state`);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const redirectUri = gmailRedirectUri();

  if (!clientId || !clientSecret) {
    return NextResponse.redirect(`${baseUrl}/workspace?gmail=not_configured`);
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      return NextResponse.redirect(`${baseUrl}/workspace?gmail=token_exchange_failed`);
    }

    const tokenData = await tokenRes.json();
    const session = {
      userId: user.id,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token ?? null,
      expiresAt: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000,
    };
    // Kept on the server too, so the agent can send follow-ups from this Gmail.
    if (isDatabaseEnabled()) await saveGmailConnection(session);
    const encrypted = sealGmailSession(session);
    const response = NextResponse.redirect(`${baseUrl}/workspace?gmail=connected`);
    response.cookies.delete(GMAIL_STATE_COOKIE);
    response.cookies.set(GMAIL_SESSION_COOKIE, encrypted, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 7,
      path: "/",
    });
    return response;
  } catch {
    return NextResponse.redirect(`${baseUrl}/workspace?gmail=error`);
  }
}

async function mobileCallback(code: string | null, state: string | null) {
  const back = (params: Record<string, string>) =>
    NextResponse.redirect(`${MOBILE_GMAIL_RETURN}?${new URLSearchParams(params).toString()}`);
  const userId = openMobileGmailState(state);
  if (!code || !userId) return back({ status: "error_state" });
  try {
    const session = await exchangeGmailCode(code, gmailRedirectUri(), userId);
    if (!session) return back({ status: "token_exchange_failed" });
    if (isDatabaseEnabled()) await saveGmailConnection(session);
    return back({ status: "connected", session: sealGmailSession(session) });
  } catch {
    return back({ status: "error" });
  }
}
