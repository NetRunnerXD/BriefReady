import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Android app's API, end to end against in-memory stand-ins for MongoDB, the session
 * and the review-link store. Analysis runs the offline rule-based analyzer.
 */

vi.mock("server-only", () => ({}));
// Route handlers call connection() to opt out of prerendering; outside Next there's no request scope.
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), connection: async () => {} }));

const db = vi.hoisted(() => ({
  projects: new Map<string, { project: Record<string, unknown>; version: number }>(),
  shares: new Map<string, { payload: Record<string, unknown>; ownerId?: string; ownerKeyHash?: string; expiresAt: Date }>(),
  user: { id: "user-1", name: "Sam", email: "sam@example.com", createdAt: "2026-01-01T00:00:00.000Z" } as null | Record<string, string>,
}));

vi.mock("@/lib/auth/server", () => ({
  getAuth: () => ({}),
  isAuthEnabled: () => true,
  getSessionUser: async () => db.user,
}));

vi.mock("@/lib/db/projects", () => {
  const key = (u: string, p: string) => `${u}/${p}`;
  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  return {
    getProject: async (u: string, p: string) => {
      const doc = db.projects.get(key(u, p));
      return doc ? clone(doc) : null;
    },
    putProject: async (u: string, project: { id: string }, baseVersion: number) => {
      const doc = db.projects.get(key(u, project.id));
      if ((doc?.version ?? 0) !== baseVersion) return { ok: false, conflict: doc ? clone(doc) : null };
      const version = baseVersion + 1;
      db.projects.set(key(u, project.id), { project: clone(project), version });
      return { ok: true, version };
    },
    listProjectDigests: async (u: string) =>
      [...db.projects.entries()].filter(([k]) => k.startsWith(`${u}/`)).map(([, d]) => clone(d.project)),
  };
});

vi.mock("@/lib/share/store", () => ({
  getShareTtlSeconds: () => 14 * 24 * 3600,
  getShareRecord: async (token: string) => db.shares.get(token) ?? null,
  saveSharedReview: async (payload: { token: string }, options: { ownerId?: string; ownerKeyHash?: string }) => {
    const prev = db.shares.get(payload.token);
    db.shares.set(payload.token, {
      payload,
      ownerId: options.ownerId ?? prev?.ownerId,
      ownerKeyHash: options.ownerKeyHash ?? prev?.ownerKeyHash,
      expiresAt: new Date(Date.now() + 14 * 24 * 3600 * 1000),
    });
  },
}));

import { GET as listProjects, POST as createProject } from "@/app/api/mobile/projects/route";
import { GET as getProject } from "@/app/api/mobile/projects/[id]/route";
import { POST as answer } from "@/app/api/mobile/projects/[id]/answers/route";
import { POST as reviewLink } from "@/app/api/mobile/projects/[id]/review-link/route";
import { POST as clientSync } from "@/app/api/mobile/projects/[id]/client-sync/route";
import { POST as changesHandled } from "@/app/api/mobile/projects/[id]/changes-handled/route";
import type { MobileProjectView } from "@/lib/mobile/view";
import { NextRequest } from "next/server";

const ORIGIN = "http://localhost:3000";
const REQUEST =
  "Hi! We run a small bakery and need a website with a menu page, an online ordering page and a contact form. " +
  "It should look modern and load quickly. We'd like it live before the holidays. Budget is flexible.";

function req(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { authorization: "Bearer signed.token", ...init.headers };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function json<T = Record<string, unknown>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

async function create(): Promise<MobileProjectView> {
  const res = await createProject(req("/api/mobile/projects", { method: "POST", body: { requestText: REQUEST } }));
  expect(res.status).toBe(200);
  return (await json<{ project: MobileProjectView }>(res)).project;
}

beforeEach(() => {
  // The rate limiter is covered by its own tests; this file makes many analyses in a row.
  vi.stubEnv("RATE_LIMIT_ENABLED", "false");
  db.projects.clear();
  db.shares.clear();
  db.user = { id: "user-1", name: "Sam", email: "sam@example.com", createdAt: "2026-01-01T00:00:00.000Z" };
});

describe("mobile API", () => {
  it("analyzes a request and saves it as a project the web workspace can open", async () => {
    const view = await create();
    expect(view.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(view.version).toBe(1);
    expect(view.requestText).toBe(REQUEST);
    expect(view.analysisMode).toBe("fallback");
    expect(view.requirements.length).toBeGreaterThan(0);
    expect(view.questions.length).toBeGreaterThan(0);
    expect(view.counts.openQuestions).toBe(view.questions.length);
    expect(view.review).toMatchObject({ hasLink: false, url: null, overall: "none" });

    // The stored project is a full WorkspaceProject, like one the web creates.
    const stored = db.projects.get(`user-1/${view.id}`)!.project;
    expect(stored).toMatchObject({ id: view.id, status: "draft", requestText: REQUEST });
    expect(stored.analysis).toBeTruthy();
    expect(Array.isArray(stored.versions)).toBe(true);

    const list = await json<{ projects: Array<{ id: string; counts: { requirements: number } }> }>(
      await listProjects(req("/api/mobile/projects"))
    );
    expect(list.projects).toHaveLength(1);
    expect(list.projects[0]).toMatchObject({ id: view.id, counts: { requirements: view.requirements.length } });
  });

  it("accepts bearer-only writes but still refuses a cross-site cookie write", async () => {
    const ok = await createProject(req("/api/mobile/projects", { method: "POST", body: { requestText: REQUEST } }));
    expect(ok.status).toBe(200);
    const crossSite = await createProject(
      new NextRequest(`${ORIGIN}/api/mobile/projects`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: "briefready.session_token=x", origin: "https://evil.example" },
        body: JSON.stringify({ requestText: REQUEST }),
      })
    );
    expect(crossSite.status).toBe(403);
  });

  it("needs a signed-in user", async () => {
    db.user = null;
    expect((await listProjects(req("/api/mobile/projects"))).status).toBe(401);
  });

  it("refuses text that isn't a client request", async () => {
    const res = await createProject(req("/api/mobile/projects", { method: "POST", body: { requestText: "asdf asdf asdf asdf" } }));
    expect([400, 422]).toContain(res.status);
    expect(db.projects.size).toBe(0);
  });

  it("records an answer and returns the updated project", async () => {
    const view = await create();
    const q = view.questions[0];
    const res = await answer(req(`/api/mobile/projects/${view.id}/answers`, { method: "POST", body: { questionId: q.id, answer: "Around 3,000 dollars" } }), ctx(view.id));
    expect(res.status).toBe(200);
    const next = (await json<{ project: MobileProjectView }>(res)).project;
    expect(next.version).toBe(2);
    expect(next.questions.find((x) => x.id === q.id)).toMatchObject({ status: "answered", answer: "Around 3,000 dollars", answeredBy: "user" });
    expect(next.counts.openQuestions).toBe(view.counts.openQuestions - 1);

    const missing = await answer(req(`/api/mobile/projects/${view.id}/answers`, { method: "POST", body: { questionId: "nope", answer: "x y z" } }), ctx(view.id));
    expect(missing.status).toBe(404);
  });

  it("shares a review link, then picks up the client's answers, approvals and change requests", async () => {
    const view = await create();
    const shared = (await json<{ project: MobileProjectView }>(await reviewLink(req(`/api/mobile/projects/${view.id}/review-link`, { method: "POST", body: {} }), ctx(view.id)))).project;
    expect(shared.status).toBe("awaiting_review");
    expect(shared.review.hasLink).toBe(true);
    expect(shared.review.url).toMatch(/^http:\/\/localhost:3000\/review\/[a-f0-9]{48}$/);
    const token = shared.review.url!.split("/").pop()!;
    expect(db.shares.get(token)?.ownerId).toBe("user-1");

    // Nothing from the client yet.
    let sync = await json<{ project: MobileProjectView; sync: { changed: boolean; linkStatus: string } }>(
      await clientSync(req(`/api/mobile/projects/${view.id}/client-sync`, { method: "POST", body: {} }), ctx(view.id))
    );
    expect(sync.sync).toMatchObject({ linkStatus: "active", changed: false });

    // The client answers one question, approves one requirement and asks to change another.
    const share = db.shares.get(token)!;
    const [r1, r2] = shared.requirements;
    expect(r2).toBeDefined();
    const q1 = shared.questions[0];
    share.payload = {
      ...share.payload,
      reviewerName: "Priya",
      clientUpdatedAt: new Date().toISOString(),
      status: "changes_requested",
      clientAnswers: { [q1.id]: "We'd like it live by 1 December" },
      clientApprovals: { [r1.id]: "approved", ...(r2 ? { [r2.id]: "changes_requested" } : {}) },
      clientRequirementNotes: r2 ? { [r2.id]: "Only pickup orders, no delivery" } : {},
      comments: [{ id: "c1", targetType: "general", author: "Priya", role: "client", comment: "Looks good overall", createdAt: new Date().toISOString() }],
    };

    sync = await json(await clientSync(req(`/api/mobile/projects/${view.id}/client-sync`, { method: "POST", body: {} }), ctx(view.id)));
    expect(sync.sync).toMatchObject({ linkStatus: "active", changed: true });
    const p = sync.project;
    expect(p.status).toBe("changes_requested");
    expect(p.review.reviewerName).toBe("Priya");
    expect(p.review.overall).toBe("changes_requested");
    expect(p.review.approvedCount).toBe(1);
    expect(p.questions.find((x) => x.id === q1.id)).toMatchObject({ answer: "We'd like it live by 1 December", answeredBy: "client" });
    expect(p.comments.map((c) => c.comment)).toContain("Looks good overall");
    if (r2) {
      expect(p.review.changeRequests).toEqual([{ requirementId: r2.id, title: r2.title, note: "Only pickup orders, no delivery" }]);
      expect(p.review.needsAttention).toBeGreaterThanOrEqual(2);

      const handled = (await json<{ project: MobileProjectView }>(
        await changesHandled(req(`/api/mobile/projects/${view.id}/changes-handled`, { method: "POST", body: {} }), ctx(view.id))
      )).project;
      expect(handled.review.changeRequests).toEqual([]);
      expect(handled.review.needsAttention).toBe(0);
    }

    // Re-sharing keeps the same link and the client's answers.
    const again = (await json<{ project: MobileProjectView }>(await reviewLink(req(`/api/mobile/projects/${view.id}/review-link`, { method: "POST", body: {} }), ctx(view.id)))).project;
    expect(again.review.url).toBe(shared.review.url);
    expect(again.status).toBe("awaiting_review");
    expect((db.shares.get(token)!.payload.clientAnswers as Record<string, string>)[q1.id]).toBe("We'd like it live by 1 December");
  });

  it("lets the user pick between their answer and a different client answer", async () => {
    const view = await create();
    const q = view.questions[0];
    await answer(req(`/api/mobile/projects/${view.id}/answers`, { method: "POST", body: { questionId: q.id, answer: "Mid January" } }), ctx(view.id));
    const shared = (await json<{ project: MobileProjectView }>(await reviewLink(req(`/api/mobile/projects/${view.id}/review-link`, { method: "POST", body: {} }), ctx(view.id)))).project;
    const token = shared.review.url!.split("/").pop()!;
    const share = db.shares.get(token)!;
    share.payload = { ...share.payload, reviewerName: "Priya", clientUpdatedAt: new Date().toISOString(), clientAnswers: { [q.id]: "End of February" } };

    const synced = (await json<{ project: MobileProjectView }>(await clientSync(req(`/api/mobile/projects/${view.id}/client-sync`, { method: "POST", body: {} }), ctx(view.id)))).project;
    expect(synced.questions[0]).toMatchObject({ answer: "Mid January", clientAnswer: "End of February" });
    expect(synced.review.needsAttention).toBe(1);

    const picked = (await json<{ project: MobileProjectView }>(
      await answer(req(`/api/mobile/projects/${view.id}/answers`, { method: "POST", body: { questionId: q.id, use: "client" } }), ctx(view.id))
    )).project;
    expect(picked.questions[0]).toMatchObject({ answer: "End of February", answeredBy: "client", clientAnswer: null });
  });

  it("reports an expired review link without changing the project", async () => {
    const view = await create();
    const shared = (await json<{ project: MobileProjectView }>(await reviewLink(req(`/api/mobile/projects/${view.id}/review-link`, { method: "POST", body: {} }), ctx(view.id)))).project;
    db.shares.clear();
    const res = await json<{ project: MobileProjectView; sync: { linkStatus: string } }>(
      await clientSync(req(`/api/mobile/projects/${view.id}/client-sync`, { method: "POST", body: {} }), ctx(view.id))
    );
    expect(res.sync.linkStatus).toBe("expired");
    expect(res.project.version).toBe(shared.version);
  });

  it("serves one project and 404s for another user's", async () => {
    const view = await create();
    expect((await getProject(req(`/api/mobile/projects/${view.id}`), ctx(view.id))).status).toBe(200);
    db.user = { id: "user-2", name: "Other", email: "o@example.com", createdAt: "2026-01-01T00:00:00.000Z" };
    expect((await getProject(req(`/api/mobile/projects/${view.id}`), ctx(view.id))).status).toBe(404);
    expect((await getProject(req(`/api/mobile/projects/bad id`), ctx("bad id"))).status).toBe(400);
  });
});
