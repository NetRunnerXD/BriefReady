import crypto from "crypto";

/**
 * Split deployment: the pages run on one host (the frontend, e.g. Vercel) and every
 * /api request is forwarded by its proxy to the API host (the backend, e.g. Render).
 * The browser only ever talks to the frontend, so cookies, OAuth redirects and the CSP
 * stay same-origin.
 *
 * - Frontend: BACKEND_URL is set. /api/* is forwarded there with PROXY_SHARED_SECRET
 *   and the client IP the frontend host verified.
 * - Backend: FRONTEND_URL is set. /api/* is answered only when the shared secret is
 *   present (the health check excepted); page requests are sent to the frontend.
 * - Neither set: one server does both, as before.
 */

export const PROXY_SECRET_HEADER = "x-briefready-proxy-secret";
export const CLIENT_IP_HEADER = "x-briefready-client-ip";

/** Paths the backend answers without the shared secret (Render's health check). */
// The agent's tick is called by a scheduler, not the frontend; it checks its own bearer secret.
export const PUBLIC_BACKEND_PATHS = new Set(["/api/health", "/api/internal/jobs/tick"]);

function cleanUrl(value: string | undefined): string | null {
  const v = value?.trim();
  if (!v) return null;
  try {
    return new URL(v).origin;
  } catch {
    return null;
  }
}

export function backendOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  return cleanUrl(env.BACKEND_URL);
}

export function frontendOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  return cleanUrl(env.FRONTEND_URL);
}

export function proxySecret(env: NodeJS.ProcessEnv = process.env): string | null {
  const v = env.PROXY_SHARED_SECRET?.trim();
  return v ? v : null;
}

/** True when the request carries the shared secret (compared in constant time). */
export function hasValidProxySecret(headers: Headers, env: NodeJS.ProcessEnv = process.env): boolean {
  const expected = proxySecret(env);
  const given = headers.get(PROXY_SECRET_HEADER);
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * The client IP a trusted frontend forwarded, or null. Only honoured on the backend of a
 * split deployment and only with the shared secret, so a visitor can't set it.
 */
export function forwardedClientIp(headers: Headers, env: NodeJS.ProcessEnv = process.env): string | null {
  if (!frontendOrigin(env) || !hasValidProxySecret(headers, env)) return null;
  const ip = headers.get(CLIENT_IP_HEADER)?.trim();
  return ip ? ip : null;
}
