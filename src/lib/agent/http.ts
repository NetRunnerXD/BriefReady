import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import type { Approval } from "@/types/agent";
import { AgentError } from "./runner";

export const NO_STORE = { "Cache-Control": "no-store" };
export const ID = /^[\w-]{1,100}$/;

export function agentError(error: unknown): NextResponse {
  if (error instanceof AgentError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers: NO_STORE });
  }
  throw error;
}

/** Parses a small JSON body (the agent's inputs are tiny). */
export async function readJson<T extends z.ZodType>(
  request: Request,
  schema: T,
  maxBytes = 64 * 1024
): Promise<{ ok: true; data: z.infer<T> } | { ok: false; response: NextResponse }> {
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    return { ok: false, response: NextResponse.json({ error: "This request is too large." }, { status: 413 }) };
  }
  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input.", code: "INVALID_INPUT" }, { status: 400 }),
    };
  }
  return { ok: true, data: parsed.data };
}

/** What the browser gets for an approval: everything the inbox shows, nothing internal. */
export function publicApproval(a: Approval) {
  const { idempotencyKey, userId, ...rest } = a;
  void idempotencyKey;
  void userId;
  return rest;
}
