import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { withDatabase } from "@/lib/auth/request";
import { isDatabaseEnabled } from "@/lib/db/client";
import { getAgentDeps } from "@/lib/agent/server";
import { tick } from "@/lib/agent/runner";

export const maxDuration = 60;

function authorized(request: NextRequest): boolean {
  const secret = process.env.AGENT_TICK_SECRET?.trim();
  if (!secret || secret.length < 32) return false;
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(secret).digest();
  return given.length > 0 && crypto.timingSafeEqual(a, b);
}

/**
 * The background worker's heartbeat. A scheduler (e.g. a Render Cron Job, once a minute)
 * calls it with `Authorization: Bearer $AGENT_TICK_SECRET`. Each call expires old approvals
 * and runs due agent steps for about 45 seconds. Without AGENT_TICK_SECRET it is off.
 */
export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (!isDatabaseEnabled()) return NextResponse.json({ error: "No database configured." }, { status: 503 });
  return withDatabase(async () => {
    const result = await tick(getAgentDeps(), { deadlineMs: 45_000 });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  });
}
