import "server-only";
import { unstable_rethrow } from "next/navigation";
import { connection, NextResponse } from "next/server";
import { getAuth, getSessionUser, type SessionUser } from "./server";

/**
 * Rejects state-changing requests that come from another site. The session cookie is
 * sameSite=lax already; this is the second check.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const allowed = new Set<string>([new URL(request.url).origin]);
  const configured = process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (configured) {
    try {
      allowed.add(new URL(configured).origin);
    } catch {
      // A malformed setting just doesn't widen the list.
    }
  }
  return allowed.has(origin);
}

/**
 * A request that proves who it is only with an Authorization bearer token and carries no
 * cookies, as the Android app sends. A browser never attaches that header on its own to a
 * cross-site request (it would need a CORS preflight, which this server never allows), so
 * the cross-site check below doesn't apply to it.
 */
export function isBearerOnly(request: Request): boolean {
  const auth = request.headers.get("authorization") ?? "";
  return /^bearer\s+\S/i.test(auth) && !request.headers.has("cookie");
}

type Guard = { user: SessionUser; error?: undefined } | { user?: undefined; error: NextResponse };

/**
 * The signed-in user, or the response to send instead: 404 when accounts are off,
 * 403 for a cross-site write, 401 when signed out.
 */
export async function requireUser(request: Request, { write = false } = {}): Promise<Guard> {
  // Always answer per request. Without this, a build that has no MONGODB_URI would
  // prerender the "accounts off" reply and serve it even after the database is configured.
  await connection();
  if (!getAuth()) {
    return { error: NextResponse.json({ error: "Accounts aren't enabled on this server." }, { status: 404 }) };
  }
  if (write && !isBearerOnly(request) && !isSameOrigin(request)) {
    return { error: NextResponse.json({ error: "Request blocked." }, { status: 403 }) };
  }
  const user = await getSessionUser(request.headers);
  if (!user) {
    return { error: NextResponse.json({ error: "Sign in to continue." }, { status: 401 }) };
  }
  return { user };
}

/**
 * Runs a database-backed handler. A database failure becomes a 503 the client can retry,
 * never a bare 500. The error text is shown only in development.
 */
export async function withDatabase(handler: () => Promise<Response>): Promise<Response> {
  // Outside the try: this marks the route as per-request, and Next stops a build-time
  // prerender by throwing here, which must not be turned into a 503.
  await connection();
  try {
    return await handler();
  } catch (err) {
    // Let Next's own control-flow errors through untouched.
    unstable_rethrow(err);
    const detail = process.env.NODE_ENV === "development" && err instanceof Error ? err.message : undefined;
    console.error(JSON.stringify({ ts: new Date().toISOString(), service: "briefready", event: "database_error", name: err instanceof Error ? err.name : "unknown" }));
    return NextResponse.json({ error: "Couldn't reach the database. Try again.", detail }, { status: 503 });
  }
}
