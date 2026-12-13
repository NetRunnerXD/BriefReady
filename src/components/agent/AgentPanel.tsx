"use client";

import { useState } from "react";
import { Bot, Pause, Play, Square } from "lucide-react";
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

  const start = async () => {
    await onBeforeStart?.();
    await agent.start(level);
  };

  return (
    <section
      aria-labelledby="agent-panel-title"
      className="rounded-[var(--radius-panel)] border border-rule bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="agent-panel-title" className="flex items-center gap-2 text-[17px] font-semibold text-ink">
            <Bot className="h-5 w-5 text-action" aria-hidden="true" />
            Clarification agent
          </h2>
          <p className="mt-1 max-w-prose text-[14px] text-graphite">
            Drafts the client questions, sends the review link once you approve, watches for answers and proposes the
            brief updates for you to apply.
          </p>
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

      {!snapshot.enabled && (
        <p className="mt-3 rounded-[var(--radius-control)] border border-rule bg-sunk p-3 text-[14px] text-graphite">
          The agent is switched off on this server.
        </p>
      )}

      {snapshot.sendMode === "dry_run" && snapshot.enabled && (
        <p className="mt-3 rounded-[var(--radius-control)] border border-unclear/40 bg-unclear-wash p-3 text-[13px] text-ink">
          Connect Gmail (under the client email draft) so the agent can send follow-ups from your address. Until then, approved emails
          are saved in the activity list, and you can copy the review link and send it yourself.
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

      <div className="mt-4">
        <AutonomySlider
          value={currentLevel}
          disabled={Boolean(busy) || !snapshot.enabled}
          onChange={(l) => (open ? agent.command("set_level", l) : setLevel(l))}
        />
      </div>

      {open && run ? (
        <>
          <p className="mt-4 text-[14px] text-ink">
            <span className="font-semibold">Now:</span> {STATE_LABELS[run.state]}
            {run.facts.round > 0 ? ` (round ${run.facts.round})` : ""}
          </p>
          {snapshot.pauseMessage && run.status === "paused" && (
            <p className="mt-1 text-[13px] text-graphite">{snapshot.pauseMessage}</p>
          )}
          <div className="mt-4">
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
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={start} disabled={!canRun || !snapshot.enabled || Boolean(busy)} loading={busy === "start"}>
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
    </section>
  );
}
