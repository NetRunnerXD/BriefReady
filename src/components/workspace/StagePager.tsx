"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { STAGES, STAGE_LABELS, type Stage, type StageInfo } from "@/lib/workspace/stages";

/**
 * Previous and next stage at the foot of every stage, so the work reads as one path
 * instead of five separate screens.
 */
export function StagePager({
  current,
  stageInfo,
  onGo,
}: {
  current: Stage;
  stageInfo: Record<Stage, StageInfo>;
  onGo: (stage: Stage) => void;
}) {
  const index = STAGES.indexOf(current);
  const prev = index > 0 ? STAGES[index - 1] : null;
  const next = index < STAGES.length - 1 ? STAGES[index + 1] : null;
  const nextLocked = next ? stageInfo[next].state === "locked" : true;

  return (
    <nav
      aria-label="Stage navigation"
      className="mt-12 flex items-stretch justify-between gap-3 border-t border-rule pt-6"
    >
      {prev ? (
        <button
          type="button"
          onClick={() => onGo(prev)}
          className="group flex min-w-0 items-center gap-3 rounded-[var(--radius-panel)] px-3 py-2.5 text-left hover:bg-sunk"
        >
          <ArrowLeft
            className="h-4 w-4 shrink-0 text-graphite transition-transform duration-200 group-hover:-translate-x-0.5"
            aria-hidden="true"
          />
          <span className="min-w-0">
            <span className="block text-[13px] text-graphite">Back to</span>
            <span className="block truncate text-[15px] font-semibold text-ink">{STAGE_LABELS[prev]}</span>
          </span>
        </button>
      ) : (
        <span />
      )}

      {next && (
        <button
          type="button"
          onClick={() => onGo(next)}
          disabled={nextLocked}
          className={cn(
            "group flex min-w-0 items-center gap-4 rounded-[var(--radius-panel)] border border-rule-strong bg-surface py-2.5 pr-4 pl-5 text-right transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-50"
          )}
        >
          <span className="min-w-0">
            <span className="block text-[13px] text-graphite">
              Step {index + 2} of {STAGES.length}
            </span>
            <span className="block truncate text-[15px] font-semibold text-ink">Continue to {STAGE_LABELS[next]}</span>
          </span>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-paper transition-transform duration-200 group-hover:translate-x-0.5">
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      )}
    </nav>
  );
}
