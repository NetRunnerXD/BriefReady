const GMAIL_SEND_OFF = true;

/**
 * Sending through the user's Gmail needs Google's restricted-scope verification before
 * the public can use it. Until then production keeps it off: GMAIL_SEND_ENABLED=true
 * turns it on, and it defaults to on only outside production.
 */
export function isGmailSendEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  // Off for now: the agent sends through the server's own address (Resend). Remove this line to bring Gmail back.
  if (GMAIL_SEND_OFF) return false;
  const flag = env.GMAIL_SEND_ENABLED?.trim().toLowerCase();
  if (flag === "true" || flag === "1") return true;
  if (flag === "false" || flag === "0") return false;
  return env.NODE_ENV !== "production";
}

/** Both OAuth client values are present. */
export function isGoogleOAuthConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
}

/** Where Google sends the Gmail consent back to. */
export function gmailRedirectUri(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.GOOGLE_REDIRECT_URI?.trim();
  if (configured) return configured;
  const base = (env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/api/auth/google/callback`;
}
