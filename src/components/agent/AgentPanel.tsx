"use client";

import { useState } from "react";
import { Bot, Pause, Play, Square, Zap } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/Button";
import { STATE_LABELS } from "@/lib/agent/labels";
import type { AutonomyLevel } from "@/types/agent";
import { ActivityTimeline } from "./ActivityTimeline";
import { ApprovalInbox } from "./ApprovalInbox";
import { AutonomySlider } from "./AutonomySlider";
import type { useAgent } from "./useAgent";

type AgentApi = ReturnType<typeof useAgent>;

/**
 * The agent for the open project: start it, see what waits for the owner, and follow what it
 * did. The agent drafts and watches; only the owner's approval sends an email or changes the brief.
 */
export function AgentPanel({
  agent,
  canRun,
  cannotRunReason,
  onBeforeStart,
}: {
  agent: AgentApi;
  /** False when the project isn't saved to the account yet, or there's no request text. */
  canRun: boolean;
  cannotRunReason?: string;
  /** Called before starting, so the server has the latest copy of the project. */
  onBeforeStart?: () => Promise<void> | void;
}) {
  const { snapshot, events, busy, error, lastDecision } = agent;
  // The level picked before a run starts; until then, the project's saved level.
  const [picked, setLevel] = useState<AutonomyLevel | null>(null);
  if (!snapshot) return null;

  const run = snapshot.run;
  const open = Boolean(run?.open);
  const level = picked ?? snapshot.policy.level ?? "L1";
  const currentLevel = open && run ? run.level : level;

  const fullAuto = snapshot.policy.fullAutonomy;
  const recipients = snapshot.policy.allowedRecipients.length;
  const toggleFullAuto = () => agent.savePolicy({ ...snapshot.policy, fullAutonomy: !fullAuto });

  const start = async () => {
    await onBeforeStart?.();
    await agent.start(level);
  };

  return (
    <section
      aria-labelledby="agent-panel-title"
      className="overflow-hidden rounded-[var(--radius-panel)] border border-action/30 bg-surface"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule bg-action-soft/60 p-4 sm:p-6">
        <div className="flex min-w-0 gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-action text-surface">
            <Bot className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="agent-panel-title" className="text-[20px] font-semibold text-ink sm:text-[22px]">
              Your clarification agent
            </h2>
            <p className="mt-0.5 max-w-prose text-[14px] text-graphite sm:text-[15px]">
              {open && run ? (
                <>
                  <span className="font-semibold text-ink">Now:</span> {STATE_LABELS[run.state]}
                  {run.facts.round > 0 ? ` (round ${run.facts.round})` : ""}
                </>
              ) : (
                "Emails the client your open questions, reads their answers and updates the brief, round after round."
              )}
            </p>
          </div>
        </div>
        {open && run && (
          <div className="flex flex-wrap gap-2">
            {run.status === "paused" ? (
              <Button size="sm" variant="secondary" onClick={() => agent.command("resume")} disabled={Boolean(busy)}>
                <Play className="h-4 w-4" aria-hidden="true" />
                Resume
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => agent.command("pause")} disabled={Boolean(busy)}>
                <Pause className="h-4 w-4" aria-hidden="true" />
                Pause
              </Button>
            )}
            <Button size="sm" variant="quiet" onClick={() => agent.command("cancel")} disabled={Boolean(busy)}>
              <Square className="h-4 w-4" aria-hidden="true" />
              Stop agent
            </Button>
          </div>
        )}
      </div>

      <div className="p-4 sm:p-6">
      {!snapshot.enabled && (
        <p className="mt-3 rounded-[var(--radius-control)] border border-rule bg-sunk p-3 text-[14px] text-graphite">
          The agent is switched off on this server.
        </p>
      )}

      {snapshot.sendMode === "dry_run" && snapshot.enabled && (
        <p className="mt-3 rounded-[var(--radius-control)] border border-unclear/40 bg-unclear-wash p-3 text-[13px] text-ink">
          Email isn&apos;t set up on this server yet, so the agent can&apos;t send. Approved emails are saved in the activity list, and you
          can copy the review link and send it yourself.
        </p>
      )}

      {snapshot.sendFrom === "gmail" && snapshot.enabled && (
        <p className="mt-3 text-[13px] text-graphite">The agent sends follow-ups from your connected Gmail.</p>
      )}

      {lastDecision?.mode === "dry_run" && lastDecision.reviewUrl && (
        <p className="mt-3 break-all rounded-[var(--radius-control)] border border-rule bg-sunk p-3 text-[13px] text-ink">
          Review link for the client: <a className="font-semibold text-action hover:underline" href={lastDecision.reviewUrl}>{lastDecision.reviewUrl}</a>
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-[var(--radius-control)] border border-missing/40 bg-missing-wash p-3 text-[13px] text-ink">
          {error}
        </p>
      )}

      <div className="mt-1">
        <AutonomySlider
          value={currentLevel}
          disabled={Boolean(busy) || !snapshot.enabled}
          onChange={(l) => (open ? agent.command("set_level", l) : setLevel(l))}
        />
      </div>

      <div
        className={cn(
          "mt-3 flex flex-wrap items-center gap-3 rounded-[var(--radius-control)] border p-3",
          fullAuto ? "border-action bg-action-soft" : "border-rule"
        )}
      >
        <Zap className={cn("h-5 w-5 shrink-0", fullAuto ? "text-action" : "text-graphite")} aria-hidden="true" />
        <div className="min-w-0 flex-1 basis-56">
          <p id="full-auto-label" className="text-[14px] font-semibold text-ink">
            Full autonomy
          </p>
          <p className="text-[13px] leading-snug text-graphite">
            {fullAuto
              ? "On: it sends every email and applies the client's answers without waiting for you."
              : "Let it send every email, including the first and the sign-off, and update the brief on its own."}
            {fullAuto && recipients === 0 ? " Add the client's email in the settings below, or emails will still wait for you." : ""}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={fullAuto}
          aria-labelledby="full-auto-label"
          onClick={toggleFullAuto}
          disabled={Boolean(busy) || !snapshot.enabled}
          className={cn(
            "relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50",
            fullAuto ? "bg-action" : "bg-rule-strong"
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-surface shadow transition-transform",
              fullAuto && "translate-x-5"
            )}
          />
        </button>
      </div>

      {open && run ? (
        <>
          {snapshot.pauseMessage && run.status === "paused" && (
            <p className="mt-1 text-[13px] text-graphite">{snapshot.pauseMessage}</p>
          )}
          <div className="mt-5">
            <h3 className="mb-2 text-[14px] font-semibold text-ink">Waiting for you</h3>
            <ApprovalInbox
              approvals={snapshot.approvals}
              busy={busy}
              sendMode={snapshot.sendMode}
              onDecide={agent.decide}
            />
          </div>
        </>
      ) : (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button size="lg" onClick={start} disabled={!canRun || !snapshot.enabled || Boolean(busy)} loading={busy === "start"}>
            <Bot className="h-4 w-4" aria-hidden="true" />
            {run ? "Run the agent again" : "Run agent"}
          </Button>
          {!canRun && cannotRunReason && <span className="text-[13px] text-graphite">{cannotRunReason}</span>}
          {run && !run.open && (
            <span className="text-[13px] text-graphite">Last run: {STATE_LABELS[run.state].toLowerCase()}.</span>
          )}
        </div>
      )}

      {run && (
        <div className="mt-5 border-t border-rule pt-4">
          <ActivityTimeline events={events} runId={run.id} />
        </div>
      )}
      </div>
    </section>
  );
}
