"use client";

import { Download } from "lucide-react";
import { cn } from "@/lib/cn";
import type { AgentEvent } from "@/types/agent";

const ACTOR_LABEL: Record<AgentEvent["actor"], string> = {
  agent: "Agent",
  user: "You",
  client: "Client",
  system: "System",
};

/** What the agent did, newest first. The full append-only log downloads as CSV. */
export function ActivityTimeline({ events, runId }: { events: AgentEvent[]; runId: string | null }) {
  const ordered = [...events].sort((a, b) => b.seq - a.seq);
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[14px] font-semibold text-ink">Activity</h3>
        {runId && (
          <a
            href={`/api/agent/events?runId=${encodeURIComponent(runId)}&format=csv`}
            className="inline-flex items-center gap-1 text-[13px] font-semibold text-action hover:underline"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download log
          </a>
        )}
      </div>
      {ordered.length === 0 ? (
        <p className="mt-2 text-[14px] text-graphite">No activity yet.</p>
      ) : (
        <ol className="mt-2 max-h-80 space-y-2 overflow-auto pr-1">
          {ordered.map((e) => (
            <li key={e.id} className="flex gap-2.5 text-[13px]">
              <span
                aria-hidden="true"
                className={cn(
                  "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                  e.actor === "client" ? "bg-confirmed" : e.actor === "user" ? "bg-action" : "bg-rule-strong",
                  (e.type === "failed" || e.type === "budget_exceeded") && "bg-missing"
                )}
              />
              <span className="min-w-0">
                <span className="text-ink">{e.summary}</span>
                <span className="block text-[12px] text-graphite">
                  {ACTOR_LABEL[e.actor]} ·{" "}
                  {new Date(e.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                  {e.tokens ? ` · ${e.tokens.input + e.tokens.output} tokens` : ""}
                  {typeof e.costUsd === "number" && e.costUsd > 0 ? ` · $${e.costUsd.toFixed(4)}` : ""}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
