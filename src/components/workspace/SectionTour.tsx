"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { Button } from "@/components/ui/Button";

/**
 * Spotlight tours, one per workspace section and tab. Each step highlights a real control on
 * the page and says what it does. A tour runs once per section on this device; "Turn off tips"
 * stops them all, and every page can replay its own tour.
 */

export interface SpotStep {
  /** CSS selector for the control. With `text`, the first match whose text contains it. */
  target?: string;
  text?: string;
  title: string;
  body: string;
}

const DONE_KEY = "briefready:section-tours";
const OFF_KEY = "briefready:section-tours-off";

function readDone(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(DONE_KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function sectionTourSeen(key: string): boolean {
  try {
    if (window.localStorage.getItem(OFF_KEY) === "1") return true;
  } catch {
    return true;
  }
  return readDone().includes(key);
}

function markSeen(key: string) {
  try {
    window.localStorage.setItem(DONE_KEY, JSON.stringify([...new Set([...readDone(), key])]));
  } catch {
    // Ignore: private mode.
  }
}

export function setSectionToursOff(off: boolean) {
  try {
    if (off) window.localStorage.setItem(OFF_KEY, "1");
    else window.localStorage.removeItem(OFF_KEY);
  } catch {
    // Ignore.
  }
}

function findTarget(step: SpotStep): HTMLElement | null {
  if (!step.target) return null;
  const all = [...document.querySelectorAll<HTMLElement>(step.target)].filter((el) => el.offsetParent !== null);
  if (!step.text) return all[0] ?? null;
  const want = step.text.toLowerCase();
  return all.find((el) => (el.textContent ?? "").toLowerCase().includes(want)) ?? null;
}

/** Drops steps whose control isn't on the page right now (e.g. a button that only shows later). */
export function availableSteps(steps: SpotStep[]): SpotStep[] {
  return steps.filter((s) => !s.target || findTarget(s));
}

type Rect = { top: number; left: number; width: number; height: number };

const PAD = 6;
const CARD_W = 340;

export function SectionTour({ tourKey, steps, onClose }: { tourKey: string; steps: SpotStep[]; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  const measure = useCallback(() => {
    const el = step ? findTarget(step) : null;
    if (!el) return setRect(null);
    const r = el.getBoundingClientRect();
    setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
  }, [step]);

  // Bring the control into view, then measure once scrolling settles.
  useLayoutEffect(() => {
    const el = step ? findTarget(step) : null;
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    const first = requestAnimationFrame(measure);
    const settled = setTimeout(measure, 450);
    return () => {
      cancelAnimationFrame(first);
      clearTimeout(settled);
    };
  }, [step, measure]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure]);

  const close = (opts: { off?: boolean } = {}) => {
    markSeen(tourKey);
    if (opts.off) setSectionToursOff(true);
    onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") {
        if (last) close();
        else setIndex((i) => i + 1);
      }
      else if (e.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!step) return null;

  // Card below the control when there's room, otherwise above; centred when there's no control.
  const vw = typeof window === "undefined" ? 1024 : window.innerWidth;
  const vh = typeof window === "undefined" ? 768 : window.innerHeight;
  const width = Math.min(CARD_W, vw - 24);
  let cardStyle: React.CSSProperties;
  if (rect) {
    const below = rect.top + rect.height + 12;
    const fitsBelow = below + 220 < vh;
    const left = Math.min(Math.max(12, rect.left), vw - width - 12);
    cardStyle = fitsBelow ? { top: below, left, width } : { bottom: Math.max(12, vh - rect.top + 12), left, width };
  } else {
    cardStyle = { top: "50%", left: "50%", width, transform: "translate(-50%, -50%)" };
  }

  return (
    <div className="fixed inset-0 z-[70]" aria-live="polite">
      {/* Dim everything except the control. Clicks on the dimmed area do nothing. */}
      {rect ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-[var(--radius-control)] outline-2 outline-offset-0 outline-action transition-all duration-300"
          style={{ ...rect, outlineStyle: "solid", boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.68)" }}
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-black/[0.68]" />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="spot-title"
        className="fade-in fixed rounded-[var(--radius-panel)] border border-rule bg-surface p-4 shadow-xl"
        style={cardStyle}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] font-semibold text-graphite tabular-nums">
            {index + 1} of {steps.length}
          </p>
          <button
            type="button"
            onClick={() => close()}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold text-graphite hover:bg-sunk hover:text-ink"
          >
            Skip
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
        <h2 id="spot-title" className="mt-1 text-[16px] font-semibold text-ink">
          {step.title}
        </h2>
        <p className="mt-1 text-[14px] leading-relaxed text-graphite">{step.body}</p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => close({ off: true })}
            className="text-[12px] text-graphite underline-offset-2 hover:text-ink hover:underline"
          >
            Turn off tips
          </button>
          <div className="flex gap-2">
            {index > 0 && (
              <Button variant="quiet" size="sm" onClick={() => setIndex(index - 1)}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </Button>
            )}
            <Button size="sm" autoFocus onClick={() => (last ? close() : setIndex(index + 1))}>
              {last ? "Got it" : "Next"}
              {!last && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
