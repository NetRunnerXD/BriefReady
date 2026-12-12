import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { bearer } from "better-auth/plugins";
import { isBearerOnly } from "@/lib/auth/request";

/**
 * How the Android app signs in: a plain POST to Better Auth's own sign-in route with no
 * Origin and no cookies, then "Authorization: Bearer <set-auth-token>" on every call.
 * Same plugin settings as src/lib/auth/server.ts, on an in-memory database.
 */
function makeAuth() {
  const db: Record<string, unknown[]> = { user: [], session: [], account: [], verification: [] };
  return betterAuth({
    baseURL: "http://localhost:3000",
    basePath: "/api/account/auth",
    secret: "test-secret-test-secret-test-secret-0123",
    trustedOrigins: ["http://localhost:3000"],
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true, minPasswordLength: 10, autoSignIn: true },
    advanced: { cookiePrefix: "briefready" },
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    plugins: [bearer({ requireSignature: true })],
  });
}

const json = { "content-type": "application/json" };

describe("Android sign-in with a bearer token", () => {
  it("signs in without Origin or cookies and gets a signed token that works as a session", async () => {
    const auth = makeAuth();
    await auth.api.signUpEmail({ body: { name: "Sam", email: "sam@example.com", password: "correct horse battery" } });

    const res = await auth.handler(
      new Request("http://localhost:3000/api/account/auth/sign-in/email", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ email: "sam@example.com", password: "correct horse battery" }),
      })
    );
    expect(res.status).toBe(200);
    const token = res.headers.get("set-auth-token");
    expect(token).toMatch(/\./); // signed: "<token>.<signature>"

    const session = await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${token}` }) });
    expect(session?.user.email).toBe("sam@example.com");

    // A bare, unsigned session token is refused.
    const raw = token!.split(".")[0];
    expect(await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${raw}` }) })).toBeNull();
    expect(await auth.api.getSession({ headers: new Headers({ authorization: "Bearer forged.value" }) })).toBeNull();

    // Signing out with the token ends the session.
    const out = await auth.handler(
      new Request("http://localhost:3000/api/account/auth/sign-out", {
        method: "POST",
        headers: { ...json, authorization: `Bearer ${token}` },
        body: "{}",
      })
    );
    expect(out.status).toBe(200);
    expect(await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${token}` }) })).toBeNull();
  });

  it("refuses a wrong password", async () => {
    const auth = makeAuth();
    await auth.api.signUpEmail({ body: { name: "Sam", email: "sam@example.com", password: "correct horse battery" } });
    const res = await auth.handler(
      new Request("http://localhost:3000/api/account/auth/sign-in/email", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ email: "sam@example.com", password: "wrong password!!" }),
      })
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("set-auth-token")).toBeNull();
  });
});

describe("isBearerOnly", () => {
  const r = (headers: Record<string, string>) => new Request("http://localhost:3000/api/x", { method: "POST", headers });
  it("is true only for a bearer token with no cookies", () => {
    expect(isBearerOnly(r({ authorization: "Bearer abc.def" }))).toBe(true);
    expect(isBearerOnly(r({ authorization: "bearer abc.def" }))).toBe(true);
    expect(isBearerOnly(r({ authorization: "Bearer abc.def", cookie: "a=b" }))).toBe(false);
    expect(isBearerOnly(r({ authorization: "Bearer " }))).toBe(false);
    expect(isBearerOnly(r({ authorization: "Basic abc" }))).toBe(false);
    expect(isBearerOnly(r({}))).toBe(false);
  });
});
