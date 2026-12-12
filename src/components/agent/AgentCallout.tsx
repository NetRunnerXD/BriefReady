"use client";

import { ArrowRight, Bot } from "lucide-react";
import { runChip, STATE_LABELS } from "@/lib/agent/labels";
import type { AgentRun } from "@/types/agent";

/**
 * A one-line pointer to the AI agent from other stages: what it is doing and whether it needs you.
 * The agent itself lives in its own section.
 */
export function AgentCallout({
  run,
  pendingApprovals,
  enabled,
  onOpen,
}: {
  run: AgentRun | null;
  pendingApprovals: number;
  enabled: boolean;
  onOpen: () => void;
}) {
  if (!enabled) return null;
  const { tone } = runChip(run, pendingApprovals);
  const line =
    pendingApprovals > 0
      ? `${pendingApprovals === 1 ? "An email or update is" : `${pendingApprovals} items are`} waiting for your approval.`
      : run?.open
        ? `${STATE_LABELS[run.state]}.`
        : "Let the agent send your open questions and follow up with the client. You choose what it sends on its own.";
  return (
    <button
      type="button"
      onClick={onOpen}
      className={
        "flex w-full items-center gap-3 rounded-[var(--radius-panel)] border p-3.5 text-left transition-colors hover:bg-sunk " +
        (tone === "attention" ? "border-unclear/50 bg-unclear-wash" : "border-rule bg-surface")
      }
    >
      <Bot className="h-5 w-5 shrink-0 text-action" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-ink">AI agent</span>
        <span className="block text-[13px] text-graphite">{line}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-action">
        {pendingApprovals > 0 ? "Review" : "Open"}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </span>
    </button>
  );
}
