"use client";

import { Bot } from "lucide-react";
import { cn } from "@/lib/cn";
import { runChip } from "@/lib/agent/labels";
import type { AgentRun } from "@/types/agent";

/** The agent's state in the workspace header. Clicking it opens the agent panel. */
export function AgentStatusChip({
  run,
  pendingApprovals,
  onClick,
}: {
  run: AgentRun | null;
  pendingApprovals: number;
  onClick?: () => void;
}) {
  const { label, tone } = runChip(run, pendingApprovals);
  // With no run yet, the chip is still the way into the agent (the sidebar is hidden on phones).
  const text = tone === "off" && !run ? "AI agent" : label;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-semibold transition-colors",
        tone === "attention" && "border-unclear/50 bg-unclear-wash text-unclear",
        tone === "active" && "border-action/40 bg-action-soft text-action",
        tone === "waiting" && "border-rule-strong bg-surface text-graphite",
        tone === "done" && "border-confirmed/40 bg-confirmed-wash text-confirmed",
        tone === "off" && "border-rule bg-surface text-graphite"
      )}
      aria-label={`Agent status: ${label}. Open the AI agent.`}
    >
      <Bot className="h-3.5 w-3.5" aria-hidden="true" />
      {text}
    </button>
  );
}
