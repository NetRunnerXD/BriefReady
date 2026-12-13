"use client";

import { ArrowRight, Bot } from "lucide-react";
import { cn } from "@/lib/cn";
import { runChip, STATE_LABELS } from "@/lib/agent/labels";
import type { AgentRun } from "@/types/agent";

/**
 * The agent's banner at the top of every stage: what it is doing, whether it needs you, and one
 * tap into it. The agent itself lives in its own view.
 */
export function AgentCallout({
  run,
  pendingApprovals,
  enabled,
  fullAutonomy = false,
  onOpen,
}: {
  run: AgentRun | null;
  pendingApprovals: number;
  enabled: boolean;
  fullAutonomy?: boolean;
  onOpen: () => void;
}) {
  if (!enabled) return null;
  const { tone } = runChip(run, pendingApprovals);
  const attention = tone === "attention";
  const title =
    pendingApprovals > 0
      ? `${pendingApprovals} ${pendingApprovals === 1 ? "item waits" : "items wait"} for your approval`
      : run?.open
        ? STATE_LABELS[run.state]
        : "Let the agent clarify this with the client";
  const line =
    pendingApprovals > 0
      ? "Emails and brief updates the agent drafted."
      : run?.open
        ? fullAutonomy
          ? "Full autonomy is on. It emails the client and updates the brief by itself."
          : "It drafts each step. You approve what goes out."
        : "It emails your open questions, reads the answers and updates the brief until the client signs off.";
  const cta = pendingApprovals > 0 ? "Review" : run?.open ? "Open agent" : "Set up agent";
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "group flex w-full flex-wrap items-center gap-3 rounded-[var(--radius-panel)] border p-3.5 text-left transition-colors sm:flex-nowrap sm:p-4",
        attention ? "border-unclear/50 bg-unclear-wash hover:border-unclear" : "border-action/30 bg-action-soft hover:border-action/60"
      )}
    >
      <span
        className={cn(
          "relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-surface",
          attention ? "bg-unclear" : "bg-action"
        )}
      >
        <Bot className="h-5 w-5" aria-hidden="true" />
        {run?.open && !attention && (
          <span className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-surface bg-confirmed" aria-hidden="true" />
        )}
      </span>
      <span className="min-w-0 flex-1 basis-48">
        <span className="block text-[12px] font-semibold text-action">AI agent</span>
        <span className="block text-[15px] font-semibold text-ink">{title}</span>
        <span className="block text-[13px] leading-snug text-graphite">{line}</span>
      </span>
      <span
        className={cn(
          "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] px-3.5 text-[14px] font-semibold text-surface",
          attention ? "bg-ink" : "bg-action group-hover:bg-action/90"
        )}
      >
        {cta}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </span>
    </button>
  );
}
