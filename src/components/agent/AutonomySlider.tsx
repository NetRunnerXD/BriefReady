"use client";

import { Lock } from "lucide-react";
import { cn } from "@/lib/cn";
import { LEVELS } from "@/lib/agent/labels";
import type { AutonomyLevel } from "@/types/agent";

/** How much the agent may do on its own. Locked levels can't be picked. */
export function AutonomySlider({
  value,
  onChange,
  disabled,
}: {
  value: AutonomyLevel;
  onChange: (level: AutonomyLevel) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="text-[13px] font-semibold text-ink">How much the agent does on its own</legend>
      <div role="radiogroup" className="mt-2 grid gap-2 sm:grid-cols-4">
        {LEVELS.map((l) => {
          const selected = l.level === value;
          return (
            <button
              key={l.level}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-disabled={l.locked || undefined}
              disabled={l.locked || disabled}
              onClick={() => !l.locked && onChange(l.level)}
              className={cn(
                "rounded-[var(--radius-control)] border p-2.5 text-left transition-colors",
                selected ? "border-action bg-action-soft" : "border-rule bg-surface hover:bg-sunk",
                l.locked && "cursor-not-allowed opacity-60 hover:bg-surface"
              )}
            >
              <span className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                {l.locked && <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
                {l.name}
              </span>
              <span className="mt-0.5 block text-[12px] leading-snug text-graphite">{l.detail}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
