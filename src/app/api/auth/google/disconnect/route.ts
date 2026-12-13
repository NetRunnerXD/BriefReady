import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/server";
import { deleteGmailConnection } from "@/lib/db/gmail";
import { isDatabaseEnabled } from "@/lib/db/client";
import { GMAIL_SESSION_COOKIE } from "@/lib/email/gmail-session";

export async function POST(request: NextRequest) {
  // The agent stops sending from this Gmail too.
  const user = isDatabaseEnabled() ? await getSessionUser(request.headers) : null;
  if (user) await deleteGmailConnection(user.id);
  const response = NextResponse.json({ disconnected: true });
  response.cookies.delete(GMAIL_SESSION_COOKIE);
  return response;
}
