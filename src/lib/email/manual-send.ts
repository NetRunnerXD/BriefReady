import "server-only";
import type { SendEmailInput } from "./gmail-send";
import { validateEmailList } from "./generator";
import { stripHeaderBreaks } from "./headers";
import { isSystemMailConfigured } from "./system-mailer";

/** At most this many addresses across To, CC and BCC on one hand-sent email. */
const MAX_RECIPIENTS = 10;

/** Whether the server can send a user's email (through Resend). */
export function isManualSendAvailable(): boolean {
  return isSystemMailConfigured();
}

/** `Dana Ray via BriefReady <agent@briefreadygo.cv>`: the server's address, under the user's name. */
export function senderFor(userName: string, emailFrom: string): string {
  const address = /<([^>]+)>/.exec(emailFrom)?.[1]?.trim() || emailFrom.trim();
  const name = stripHeaderBreaks(userName).replace(/["<>\\]/g, "").trim().slice(0, 80);
  return name ? `"${name} via BriefReady" <${address}>` : stripHeaderBreaks(emailFrom);
}

export type ManualSendResult =
  | { ok: true; messageId: string; sentAt: string }
  | { ok: false; status: number; error: string };

/**
 * Sends an email the user wrote and confirmed, from the server's address with the user's
 * name on it. Replies go to the user's own email.
 */
export async function sendAsUser(
  user: { id: string; name: string; email: string },
  input: SendEmailInput
): Promise<ManualSendResult> {
  if (!isManualSendAvailable()) return { ok: false, status: 503, error: "Email isn't set up on this server." };
  const lists = { to: validateEmailList(input.recipient), cc: validateEmailList(input.cc), bcc: validateEmailList(input.bcc) };
  for (const [field, list] of Object.entries(lists)) {
    if (!list.valid) return { ok: false, status: 400, error: `Invalid ${field.toUpperCase()} email: ${list.invalidEmail}` };
  }
  if (lists.to.emails.length === 0) return { ok: false, status: 400, error: "Add the client's email address." };
  if (lists.to.emails.length + lists.cc.emails.length + lists.bcc.emails.length > MAX_RECIPIENTS) {
    return { ok: false, status: 400, error: `Send to ${MAX_RECIPIENTS} addresses at most.` };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
        "Content-Type": "application/json",
        // Resend drops a repeat with the same key, so a double tap never sends twice.
        "Idempotency-Key": `${user.id}:${input.idempotencyKey}`.slice(0, 256),
      },
      body: JSON.stringify({
        from: senderFor(user.name, process.env.EMAIL_FROM!),
        to: lists.to.emails,
        ...(lists.cc.emails.length ? { cc: lists.cc.emails } : {}),
        ...(lists.bcc.emails.length ? { bcc: lists.bcc.emails } : {}),
        reply_to: stripHeaderBreaks(user.email),
        subject: input.subject,
        text: input.body,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(JSON.stringify({ event: "manual_mail_failed", status: res.status }));
      return { ok: false, status: 502, error: `The email didn't go out (the mail service answered ${res.status}).` };
    }
    const json = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, messageId: json.id ?? "", sentAt: new Date().toISOString() };
  } catch {
    return { ok: false, status: 502, error: "The mail service couldn't be reached. Try again." };
  }
}
