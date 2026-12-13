"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { setSectionToursOff } from "./SectionTour";
import type { Stage } from "@/lib/workspace/stages";

const STORAGE_KEY = "briefready:tour-done";

/** True once the user finished or skipped the tour on this device. */
export function tourDone(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return true;
  }
}

function markTourDone() {
  try {
    window.localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // Private mode: the tour may show again next time.
  }
}

export interface TourStep {
  id: "welcome" | Stage | "agent" | "done";
  title: string;
  text: string;
  points: string[];
  /** Workspace section to show behind the tour while this step is open. */
  stage?: Stage;
  scene: ReactNode;
}

/* ---------- Animated demo clips ---------- */

function Clip({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div role="img" aria-label={label} className="tour-clip relative h-full w-full overflow-hidden">
      {children}
    </div>
  );
}

const bar = "rounded-full bg-graphite/25";

function WelcomeScene() {
  return (
    <Clip label="The five stages light up in order: Request, Review, Questions, Brief, Share.">
      <div className="flex h-full items-center justify-center gap-2 px-4">
        {["Request", "Review", "Questions", "Brief", "Share"].map((s, i) => (
          <div key={s} className="flex items-center gap-2">
            <span
              className="tour-pop rounded-[var(--radius-control)] border border-rule bg-surface px-2.5 py-1.5 text-[12px] font-semibold text-ink"
              style={{ animationDelay: `${i * 0.6}s` }}
            >
              {i + 1}. {s}
            </span>
            {i < 4 && <ArrowRight className="h-3.5 w-3.5 text-graphite" aria-hidden="true" />}
          </div>
        ))}
      </div>
    </Clip>
  );
}

function RequestScene() {
  return (
    <Clip label="An email from a client is pasted in, then Analyze is clicked.">
      <div className="mx-auto mt-6 w-[78%] rounded-[var(--radius-control)] border border-rule bg-surface p-3">
        <p className="text-[11px] font-semibold text-graphite">Client&apos;s request</p>
        <div className="mt-2 space-y-1.5">
          {[90, 75, 82, 55].map((w, i) => (
            <div key={i} className={cn(bar, "tour-type h-2")} style={{ width: `${w}%`, animationDelay: `${i * 0.5}s` }} />
          ))}
        </div>
        <span className="tour-click mt-3 inline-block rounded-[var(--radius-control)] bg-action px-2.5 py-1 text-[11px] font-semibold text-action-ink">
          Analyze
        </span>
      </div>
      <span className="tour-cursor" aria-hidden="true" />
    </Clip>
  );
}

function ReviewScene() {
  const rows = [
    ["Online ordering", "Confirmed", "bg-confirmed"],
    ["Delivery area", "Unclear", "bg-unclear"],
    ["Payment methods", "Missing", "bg-missing"],
  ] as const;
  return (
    <Clip label="Requirements appear one by one, marked confirmed, unclear or missing.">
      <div className="mx-auto mt-5 w-[80%] space-y-2">
        {rows.map(([t, s, c], i) => (
          <div
            key={t}
            className="tour-pop flex items-center justify-between rounded-[var(--radius-control)] border border-rule bg-surface px-3 py-2"
            style={{ animationDelay: `${i * 0.7}s` }}
          >
            <span className="text-[12px] font-semibold text-ink">{t}</span>
            <span className="flex items-center gap-1.5 text-[11px] text-graphite">
              <span className={cn("h-2 w-2 rounded-full", c)} />
              {s}
            </span>
          </div>
        ))}
      </div>
    </Clip>
  );
}

function QuestionsScene() {
  return (
    <Clip label="A question is answered and ticked off.">
      <div className="mx-auto mt-5 w-[80%] rounded-[var(--radius-control)] border border-rule bg-surface p-3">
        <p className="text-[12px] font-semibold text-ink">Which areas do you deliver to?</p>
        <div className="mt-2 h-7 rounded-[var(--radius-control)] border border-rule-strong px-2 py-1.5">
          <div className={cn(bar, "tour-type h-2")} style={{ width: "60%", animationDelay: "0.4s" }} />
        </div>
        <span className="tour-check mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-confirmed">
          ✓ Answered
        </span>
      </div>
    </Clip>
  );
}

function BriefScene() {
  return (
    <Clip label="A brief document builds up, then a quote total appears.">
      <div className="mx-auto mt-4 flex w-[84%] gap-3">
        <div className="flex-1 rounded-[var(--radius-control)] border border-rule bg-surface p-3">
          <div className="h-2.5 w-1/2 rounded-full bg-ink/70" />
          {[95, 80, 88, 70, 60].map((w, i) => (
            <div key={i} className={cn(bar, "tour-type mt-1.5 h-1.5")} style={{ width: `${w}%`, animationDelay: `${i * 0.35}s` }} />
          ))}
        </div>
        <div className="tour-pop w-[38%] rounded-[var(--radius-control)] border border-action/40 bg-action-soft p-3" style={{ animationDelay: "2s" }}>
          <p className="text-[10px] text-graphite">Quote total</p>
          <p className="text-[15px] font-semibold text-ink">₹1,54,000</p>
          <p className="text-[10px] text-graphite">About 6 weeks</p>
        </div>
      </div>
    </Clip>
  );
}

function ShareScene() {
  return (
    <Clip label="A review link is copied and the client approves the brief.">
      <div className="mx-auto mt-5 w-[80%] space-y-2">
        <div className="flex items-center gap-2 rounded-[var(--radius-control)] border border-rule bg-surface px-3 py-2">
          <span className="truncate font-mono text-[11px] text-action">briefready.app/review/…</span>
          <span className="tour-click ml-auto rounded border border-rule-strong px-2 py-0.5 text-[10px] font-semibold text-ink">Copy</span>
        </div>
        <div className="tour-pop rounded-[var(--radius-control)] border border-confirmed/40 bg-confirmed-wash px-3 py-2 text-[12px] font-semibold text-confirmed" style={{ animationDelay: "2.2s" }}>
          ✓ Client approved the brief
        </div>
      </div>
    </Clip>
  );
}

function AgentScene() {
  return (
    <Clip label="The agent drafts an email, waits for approval, and it is approved.">
      <div className="mx-auto mt-4 w-[80%] rounded-[var(--radius-control)] border border-rule bg-surface p-3">
        <p className="text-[11px] text-graphite">Drafted by the agent</p>
        <p className="text-[12px] font-semibold text-ink">Send 3 questions to the client</p>
        {[85, 70].map((w, i) => (
          <div key={i} className={cn(bar, "tour-type mt-1.5 h-1.5")} style={{ width: `${w}%`, animationDelay: `${i * 0.4}s` }} />
        ))}
        <div className="mt-2.5 flex gap-2">
          <span className="tour-click rounded bg-action px-2 py-0.5 text-[10px] font-semibold text-action-ink">Approve</span>
          <span className="rounded border border-rule-strong px-2 py-0.5 text-[10px] text-graphite">Edit</span>
        </div>
      </div>
    </Clip>
  );
}

function DoneScene() {
  return (
    <Clip label="A check mark appears.">
      <div className="flex h-full items-center justify-center">
        <span className="tour-check flex h-14 w-14 items-center justify-center rounded-full bg-confirmed-wash text-[26px] text-confirmed">✓</span>
      </div>
    </Clip>
  );
}

export function buildTourSteps({ agent }: { agent: boolean }): TourStep[] {
  const steps: TourStep[] = [
    {
      id: "welcome",
      title: "Welcome to your workspace",
      text: "BriefReady turns a messy client request into a clear brief and a quote, in five stages. This tour takes about a minute.",
      points: ["The left bar shows the stages and what needs you.", "The Next step card always says what to do now.", "Press Ctrl+K (⌘K on Mac) to search anything."],
      scene: <WelcomeScene />,
    },
    ...(agent
      ? [
          {
            id: "agent" as const,
            title: "Your AI agent does the back-and-forth",
            text: "Once a request is analyzed, the agent emails the client your open questions, reads their answers, updates the brief and asks again until they sign off.",
            points: [
              "It sits at the top of the sidebar and every stage.",
              "Pick how much it does alone, up to full autonomy.",
              "Set its tone, sign-off and limits per project.",
            ],
            scene: <AgentScene />,
          } satisfies TourStep,
        ]
      : []),
    {
      id: "request",
      stage: "request",
      title: "1. Request",
      text: "Paste the client's email, message or notes, or start from a sample. Then click Analyze.",
      points: ["Use their exact words. Everything later links back to them.", "You can add more messages from the client at any time."],
      scene: <RequestScene />,
    },
    {
      id: "review",
      stage: "review",
      title: "2. Review",
      text: "See every requirement found in the request, marked confirmed, unclear or missing.",
      points: ["Each item quotes the client, so you can check it.", "Settle the unclear and missing ones before you quote."],
      scene: <ReviewScene />,
    },
    {
      id: "questions",
      stage: "questions",
      title: "3. Questions",
      text: "The questions to ask the client so nothing is guessed. Answer what you already know, and send the rest.",
      points: ["Questions that block the quote come first.", "Answers update the brief for you."],
      scene: <QuestionsScene />,
    },
    {
      id: "brief",
      stage: "brief",
      title: "4. Brief and quote",
      text: "The brief is ready to share, and the Proposal tab turns it into a priced quote in three steps.",
      points: ["Set your rate once and reuse it.", "Approve a version before the client sees a price."],
      scene: <BriefScene />,
    },
    {
      id: "share",
      stage: "share",
      title: "5. Share",
      text: "Send one review link. The client answers questions and approves the brief, with no account needed.",
      points: ["Their answers and change requests show up here on their own.", "Export the brief as Word, PDF or Markdown."],
      scene: <ShareScene />,
    },
  ];
  steps.push({
    id: "done",
    title: "You're ready",
    text: "Start with a request of your own, or try a sample. You can replay this tour any time from the sidebar.",
    points: [],
    scene: <DoneScene />,
  });
  return steps;
}

/**
 * A short guided tour of the workspace for new users. Each step has a looping demo clip and a
 * plain explanation, and moves the workspace to the matching stage. Skip ends it at any point.
 */
export function WorkspaceTour({
  steps,
  onClose,
  onShowStage,
}: {
  steps: TourStep[];
  onClose: () => void;
  onShowStage?: (stage: Stage) => void;
}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [clipKey, setClipKey] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  const finish = () => {
    markTourDone();
    onClose();
  };
  // Skipping means "no tours": the per-page tours stay off too (each page keeps its own "Tour this page").
  const skip = () => {
    setSectionToursOff(true);
    finish();
  };

  const goTo = (i: number) => {
    const next = Math.max(0, Math.min(steps.length - 1, i));
    setIndex(next);
    setClipKey((k) => k + 1);
    setPlaying(true);
    const stage = steps[next].stage;
    if (stage) onShowStage?.(stage);
  };

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") skip();
      else if (e.key === "ArrowRight" && !last) goTo(index + 1);
      else if (e.key === "ArrowLeft" && index > 0) goTo(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/40 p-3 backdrop-blur-[2px] sm:items-center">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        tabIndex={-1}
        className="fade-in max-h-[calc(100dvh-24px)] w-full max-w-lg overflow-y-auto rounded-[var(--radius-panel)] border border-rule bg-surface shadow-xl outline-none"
      >
        <div className="relative h-36 border-b border-rule bg-sunk sm:h-44" data-paused={playing ? undefined : ""}>
          <div key={clipKey} className="h-full">
            {step.scene}
          </div>
          <div className="absolute bottom-2 left-2 flex gap-1">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface/90 text-ink shadow hover:bg-surface"
              aria-label={playing ? "Pause demo" : "Play demo"}
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setClipKey((k) => k + 1);
                setPlaying(true);
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface/90 text-ink shadow hover:bg-surface"
              aria-label="Replay demo"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[12px] font-semibold text-graphite tabular-nums">
              Step {index + 1} of {steps.length}
            </p>
            {!last && (
              <button
                type="button"
                onClick={skip}
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[13px] font-semibold text-graphite hover:bg-sunk hover:text-ink"
              >
                Skip tour
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <h2 id="tour-title" className="mt-1 text-[19px] font-semibold text-ink">
            {step.title}
          </h2>
          <p className="mt-1.5 text-[15px] text-ink">{step.text}</p>
          {step.points.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-[14px] text-graphite">
              {step.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}

          <div className="mt-5 flex items-center justify-between gap-3">
            <div className="flex gap-1.5" role="tablist" aria-label="Tour steps">
              {steps.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  aria-label={`Go to step ${i + 1}: ${s.title}`}
                  onClick={() => goTo(i)}
                  className={cn("h-2 rounded-full transition-all", i === index ? "w-5 bg-action" : "w-2 bg-rule-strong hover:bg-graphite")}
                />
              ))}
            </div>
            <div className="flex gap-2">
              {index > 0 && (
                <Button variant="quiet" size="sm" onClick={() => goTo(index - 1)}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back
                </Button>
              )}
              <Button size="sm" onClick={() => (last ? finish() : goTo(index + 1))}>
                {last ? "Start working" : index === 0 ? "Show me" : "Next"}
                {!last && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
