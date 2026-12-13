"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentEvent, AgentPolicyRules, AgentRun, Approval, AutonomyLevel, DecideApprovalInput } from "@/types/agent";

export type PublicApproval = Omit<Approval, "idempotencyKey" | "userId">;

export interface DecisionResult {
  approvalId: string;
  mode?: "live" | "dry_run";
  reviewUrl?: string;
}

export interface AgentSnapshot {
  enabled: boolean;
  sendMode: "live" | "dry_run";
  /** How the agent sends: the owner's connected Gmail, the server's mail service, or not at all. */
  sendFrom?: "gmail" | "resend" | null;
  run: AgentRun | null;
  pauseMessage: string | null;
  approvals: PublicApproval[];
  policy: AgentPolicyRules;
}

const POLL_MS = 20_000;

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json?.error === "string" ? json.error : "Something went wrong. Try again.");
  return json as T;
}

/**
 * The agent for one project: its run, pending approvals and timeline. Refreshes every 20
 * seconds while the page is visible; each refresh also lets the server run a due step.
 * `onProjectChanged` fires when the agent changed the project, so the workspace can pull it.
 */
export function useAgent(projectId: string | null, { enabled, onProjectChanged }: { enabled: boolean; onProjectChanged?: () => void }) {
  const [snapshot, setSnapshot] = useState<AgentSnapshot | null>(null);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastDecision, setLastDecision] = useState<DecisionResult | null>(null);
  const lastSeq = useRef<string>("");
  const changedRef = useRef(onProjectChanged);
  useEffect(() => {
    changedRef.current = onProjectChanged;
  }, [onProjectChanged]);

  // Start clean when the project changes (reset during render, as React recommends).
  const key = enabled && projectId ? projectId : null;
  const [shownKey, setShownKey] = useState(key);
  if (key !== shownKey) {
    setShownKey(key);
    setSnapshot(null);
    setEvents([]);
    setError(null);
    setLastDecision(null);
  }
  const keyRef = useRef(key);

  const refresh = useCallback(
    async ({ kick = true, check = false }: { kick?: boolean; check?: boolean } = {}) => {
      if (!enabled || !projectId) return;
      try {
        // `check` asks the server to look at the review link now instead of at its next poll.
        const flags = `${kick ? "&kick=1" : ""}${check ? "&check=1" : ""}`;
        const snap = await call<AgentSnapshot>(`/api/agent/runs?projectId=${encodeURIComponent(projectId)}${flags}`);
        if (keyRef.current !== projectId) return; // The owner switched projects meanwhile.
        setSnapshot(snap);
        const key = snap.run ? `${snap.run.id}:${snap.run.eventSeq}` : "";
        if (key !== lastSeq.current) {
          const hadRun = lastSeq.current !== "";
          lastSeq.current = key;
          if (snap.run) {
            const ev = await call<{ events: AgentEvent[] }>(`/api/agent/events?runId=${encodeURIComponent(snap.run.id)}`);
            setEvents(ev.events);
          } else setEvents([]);
          if (hadRun) changedRef.current?.();
        }
      } catch {
        // Keep the last good state; the next refresh tries again.
      }
    },
    [enabled, projectId]
  );


  useEffect(() => {
    keyRef.current = key;
    lastSeq.current = "";
    if (!key) return;
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [key, refresh]);

  const act = useCallback(
    async (label: string, fn: () => Promise<unknown>) => {
      setBusy(label);
      setError(null);
      try {
        await fn();
        await refresh({ kick: false });
        changedRef.current?.();
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
        return false;
      } finally {
        setBusy(null);
      }
    },
    [refresh]
  );

  const start = (level: AutonomyLevel) =>
    act("start", () => call("/api/agent/runs", { method: "POST", body: JSON.stringify({ projectId, level }) }));
  const command = (action: "pause" | "resume" | "cancel" | "set_level", level?: AutonomyLevel) =>
    snapshot?.run
      ? act(action, () => call(`/api/agent/runs/${snapshot.run!.id}`, { method: "PATCH", body: JSON.stringify({ action, level }) }))
      : Promise.resolve(false);
  const decide = (approvalId: string, decision: DecideApprovalInput) =>
    act(`approval:${approvalId}`, async () => {
      const res = await call<{ mode?: "live" | "dry_run"; reviewUrl?: string }>(`/api/agent/approvals/${approvalId}`, {
        method: "POST",
        body: JSON.stringify(decision),
      });
      setLastDecision({ approvalId, mode: res.mode, reviewUrl: res.reviewUrl });
    });
  const savePolicy = (policy: AgentPolicyRules) =>
    act("policy", () => call("/api/agent/policy", { method: "PUT", body: JSON.stringify({ ...policy, projectId }) }));

  // The agent reads the review link itself only while it waits for the client and isn't paused.
  const run = snapshot?.run;
  const watching = Boolean(run?.open && run.state === "waiting_on_client" && run.status !== "paused");
  return { snapshot, events, busy, error, lastDecision, watching, refresh, start, command, decide, savePolicy, clearError: () => setError(null) };
}
