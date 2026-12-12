import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Android app's workspace endpoints (rename, delete, scope edits, documents), end to end against in-memory stand-ins for MongoDB, the session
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
    deleteProject: async (u: string, p: string) => db.projects.delete(key(u, p)),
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


import { POST as createProject } from "@/app/api/mobile/projects/route";
import { DELETE as deleteProject, GET as getProject, PATCH as renameProject } from "@/app/api/mobile/projects/[id]/route";
import { POST as editRequirements } from "@/app/api/mobile/projects/[id]/requirements/route";
import { GET as documents } from "@/app/api/mobile/projects/[id]/documents/route";
import { POST as workspace } from "@/app/api/mobile/projects/[id]/workspace/route";
import type { MobileDocuments } from "@/lib/mobile/documents";
import type { MobileProjectView } from "@/lib/mobile/view";
import { NextRequest } from "next/server";

const ORIGIN = "http://localhost:3000";
const REQUEST =
  "Hi! We run a small bakery and need a website with a menu page, an online ordering page and a contact form. " +
  "It should look modern and load quickly. We'd like it live before the holidays. Budget is around $5,000.";

function req(path: string, init: { method?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { authorization: "Bearer signed.token" };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function create(): Promise<MobileProjectView> {
  const res = await createProject(req("/api/mobile/projects", { method: "POST", body: { requestText: REQUEST } }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { project: MobileProjectView }).project;
}

async function edit(id: string, body: unknown) {
  return editRequirements(req(`/api/mobile/projects/${id}/requirements`, { method: "POST", body }), ctx(id));
}

beforeEach(() => {
  vi.stubEnv("RATE_LIMIT_ENABLED", "false");
  db.projects.clear();
  db.shares.clear();
  db.user = { id: "user-1", name: "Sam", email: "sam@example.com", createdAt: "2026-01-01T00:00:00.000Z" };
});

describe("mobile workspace API", () => {
  it("renames a project", async () => {
    const view = await create();
    const res = await renameProject(req(`/api/mobile/projects/${view.id}`, { method: "PATCH", body: { name: "Bakery site" } }), ctx(view.id));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { project: MobileProjectView }).project.name).toBe("Bakery site");
    const empty = await renameProject(req(`/api/mobile/projects/${view.id}`, { method: "PATCH", body: { name: "  " } }), ctx(view.id));
    expect(empty.status).toBe(400);
  });

  it("deletes a project", async () => {
    const view = await create();
    const res = await deleteProject(req(`/api/mobile/projects/${view.id}`, { method: "DELETE" }), ctx(view.id));
    expect(res.status).toBe(200);
    expect((await getProject(req(`/api/mobile/projects/${view.id}`), ctx(view.id))).status).toBe(404);
    expect((await deleteProject(req(`/api/mobile/projects/${view.id}`, { method: "DELETE" }), ctx(view.id))).status).toBe(404);
  });

  it("adds, changes and removes requirements, with counts kept in step", async () => {
    const view = await create();
    const before = view.requirements.length;

    const added = ((await (await edit(view.id, { action: "add", title: "Gift cards", description: "Sell gift cards online" })).json()) as {
      project: MobileProjectView;
    }).project;
    expect(added.requirements).toHaveLength(before + 1);
    const gift = added.requirements.find((r) => r.title === "Gift cards")!;
    expect(gift.status).toBe("unclear");

    const changed = ((await (await edit(view.id, { action: "update", requirementId: gift.id, status: "confirmed" })).json()) as {
      project: MobileProjectView;
    }).project;
    expect(changed.requirements.find((r) => r.id === gift.id)!.status).toBe("confirmed");
    expect(changed.counts.confirmed).toBe(changed.requirements.filter((r) => r.status === "confirmed").length);

    const removed = ((await (await edit(view.id, { action: "delete", requirementId: gift.id })).json()) as { project: MobileProjectView }).project;
    expect(removed.requirements).toHaveLength(before);

    expect((await edit(view.id, { action: "delete", requirementId: gift.id })).status).toBe(404);
    expect((await edit(view.id, { action: "update", requirementId: gift.id, status: "maybe" })).status).toBe(400);
  });

  it("serves the brief, spec, proposal estimate and history", async () => {
    const view = await create();
    await edit(view.id, { action: "add", title: "Gift cards", description: "Sell gift cards online" });
    const res = await documents(req(`/api/mobile/projects/${view.id}/documents`), ctx(view.id));
    expect(res.status).toBe(200);
    const docs = (await res.json()) as MobileDocuments;
    expect(docs.brief.markdown.length).toBeGreaterThan(20);
    expect(docs.spec.title).toMatch(/Requirements Specification/);
    expect(docs.history[0]).toMatchObject({ label: "Gift cards", action: "added", by: "You" });
    expect(docs.proposal).not.toBeNull();
    expect(docs.proposal!.draft).toBe(true);
    expect(docs.proposal!.preliminary).toBe(true);
    expect(docs.proposal!.clientReady).toBe(false);
    expect(docs.proposal!.markdown).toContain("#");
    expect(Array.isArray(docs.checklist)).toBe(true);
    // Read-only: nothing was written to the project.
    expect(db.projects.get(`user-1/${view.id}`)!.version).toBe(2);
  });

  it("only serves documents for the owner's projects", async () => {
    const view = await create();
    db.user = { id: "user-2", name: "Other", email: "o@example.com", createdAt: "2026-01-01T00:00:00.000Z" };
    expect((await documents(req(`/api/mobile/projects/${view.id}/documents`), ctx(view.id))).status).toBe(404);
  });

  async function act(id: string, body: unknown) {
    return workspace(req(`/api/mobile/projects/${id}/workspace`, { method: "POST", body }), ctx(id));
  }
  async function docsOf(id: string) {
    return (await (await documents(req(`/api/mobile/projects/${id}/documents`), ctx(id))).json()) as MobileDocuments;
  }

  it("edits the brief and keeps it in the exports", async () => {
    const view = await create();
    expect((await act(view.id, { action: "brief_text", field: "projectOverview", value: "A bakery site with ordering." })).status).toBe(200);
    expect((await act(view.id, { action: "brief_list", field: "confirmedFeatures", items: ["Menu page", "Gift cards"] })).status).toBe(200);
    const docs = await docsOf(view.id);
    expect(docs.briefFields.find((f) => f.key === "projectOverview")!.value).toBe("A bakery site with ordering.");
    expect(docs.briefFields.find((f) => f.key === "confirmedFeatures")!.items).toEqual(["Menu page", "Gift cards"]);
    expect(docs.exports.map((e) => e.scope)).toContain("clarification_questions");
    expect(docs.exports.every((e) => e.text.length > 0)).toBe(true);
    expect((await act(view.id, { action: "brief_text", field: "nope", value: "x" })).status).toBe(400);
  });

  it("ticks checklist tasks and records decisions", async () => {
    const view = await create();
    const stored = db.projects.get(`user-1/${view.id}`)!;
    stored.project.checklistTasks = [
      { id: "t1", title: "Set up hosting", description: "", priority: "high", status: "todo", category: "setup", notes: "", completed: false, source: "manual", order: 1 },
    ];
    expect((await act(view.id, { action: "checklist", taskId: "t1", completed: true })).status).toBe(200);
    expect((await docsOf(view.id)).checklist[0].completed).toBe(true);
    expect((await act(view.id, { action: "checklist", taskId: "zz", completed: true })).status).toBe(404);

    expect((await act(view.id, { action: "decision", text: "Use Stripe for payments" })).status).toBe(200);
    expect((await docsOf(view.id)).history[0]).toMatchObject({ label: "Decision", detail: "Use Stripe for payments" });
  });

  it("drafts an email without changing the project", async () => {
    const view = await create();
    const before = db.projects.get(`user-1/${view.id}`)!.version;
    const res = await act(view.id, { action: "email_draft", template: "clarification_request", tone: "friendly" });
    expect(res.status).toBe(200);
    const { draft } = (await res.json()) as { draft: { subject: string; body: string } };
    expect(draft.subject.length).toBeGreaterThan(0);
    expect(draft.body.length).toBeGreaterThan(20);
    expect(db.projects.get(`user-1/${view.id}`)!.version).toBe(before);
  });

  it("saves proposal rates and refuses approval until the proposal is ready", async () => {
    const view = await create();
    const saved = await act(view.id, { action: "proposal_settings", settings: { businessName: "Crumb Studio", hourlyRate: 60, currency: "usd" } });
    expect(saved.status).toBe(200);
    const docs = await docsOf(view.id);
    expect(docs.proposal!.settings).toMatchObject({ businessName: "Crumb Studio", hourlyRate: 60, currency: "USD", hourlyRateIsPlaceholder: false });
    expect(docs.proposal!.blockers.length).toBeGreaterThan(0);

    const refused = await act(view.id, { action: "proposal_approve" });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { blockers: string[] }).blockers.length).toBeGreaterThan(0);
  });
});
