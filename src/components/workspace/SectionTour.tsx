"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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
  // Best match first: the whole label, then a label that starts with it, then one that contains it,
  // so "All" finds the filter tab and not "Approve all".
  const want = step.text.toLowerCase();
  const label = (el: HTMLElement) => (el.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return (
    all.find((el) => label(el) === want) ??
    all.find((el) => label(el).startsWith(want)) ??
    all.find((el) => label(el).includes(want)) ??
    null
  );
}

/** Drops steps whose control isn't on the page right now (e.g. a button that only shows later). */
export function availableSteps(steps: SpotStep[]): SpotStep[] {
  return steps.filter((s) => !s.target || findTarget(s));
}

type Rect = { top: number; left: number; width: number; height: number };

const PAD = 6;
const CARD_W = 340;
const GAP = 12;
const EDGE = 12;

/** Where the tip card goes: beside the control where it fits, never off screen. */
export function placeCard(
  rect: Rect | null,
  card: { width: number; height: number },
  view: { width: number; height: number }
): React.CSSProperties {
  const { width: vw, height: vh } = view;
  const w = Math.min(card.width, vw - EDGE * 2);
  const h = Math.min(card.height, vh - EDGE * 2);
  if (!rect) return { top: Math.max(EDGE, (vh - h) / 2), left: (vw - w) / 2, width: w };
  // Phones: a sheet along the bottom, or the top when the control sits low.
  if (vw < 640) {
    const lowControl = rect.top + rect.height / 2 > vh / 2;
    return lowControl ? { top: EDGE, left: EDGE, width: vw - EDGE * 2 } : { bottom: EDGE, left: EDGE, width: vw - EDGE * 2 };
  }
  const clampLeft = (x: number) => Math.min(Math.max(EDGE, x), vw - w - EDGE);
  const clampTop = (y: number) => Math.min(Math.max(EDGE, y), vh - h - EDGE);
  const bottom = rect.top + rect.height;
  if (bottom + GAP + h <= vh - EDGE) return { top: bottom + GAP, left: clampLeft(rect.left), width: w };
  if (rect.top - GAP - h >= EDGE) return { top: rect.top - GAP - h, left: clampLeft(rect.left), width: w };
  const right = rect.left + rect.width;
  if (right + GAP + w <= vw - EDGE) return { top: clampTop(rect.top), left: right + GAP, width: w };
  if (rect.left - GAP - w >= EDGE) return { top: clampTop(rect.top), left: rect.left - GAP - w, width: w };
  // The control fills the screen: sit over its lower edge.
  return { top: vh - h - EDGE, left: clampLeft(rect.left + rect.width - w), width: w };
}

export function SectionTour({ tourKey, steps, onClose }: { tourKey: string; steps: SpotStep[]; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState({ width: CARD_W, height: 200 });
  const [view, setView] = useState({ width: 1024, height: 768 });
  const step = steps[index];
  const last = index === steps.length - 1;

  const measure = useCallback(() => {
    const el = step ? findTarget(step) : null;
    setView({ width: window.innerWidth, height: window.innerHeight });
    if (!el) return setRect(null);
    // Keep the highlight inside the screen, so a tall control doesn't push its outline away.
    const r = el.getBoundingClientRect();
    const top = Math.max(4, r.top - PAD);
    const left = Math.max(4, r.left - PAD);
    const bottom = Math.min(window.innerHeight - 4, r.bottom + PAD);
    const right = Math.min(window.innerWidth - 4, r.right + PAD);
    setRect({ top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) });
  }, [step]);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (el) setCardSize({ width: CARD_W, height: el.offsetHeight });
  }, [step, view.width]);

  // Bring the control into view, then measure once scrolling settles.
  useLayoutEffect(() => {
    const el = step ? findTarget(step) : null;
    if (el) {
      // A tall control is shown from its top, with room under the header; a small one is centred.
      const tall = el.getBoundingClientRect().height > window.innerHeight * 0.55;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (tall) {
        const y = el.getBoundingClientRect().top + window.scrollY - 80;
        window.scrollTo({ top: Math.max(0, y), behavior: reduce ? "auto" : "smooth" });
      } else {
        el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
      }
    }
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

  const cardStyle = placeCard(rect, cardSize, view);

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
        ref={cardRef}
        className="fade-in fixed max-h-[calc(100dvh-24px)] overflow-y-auto rounded-[var(--radius-panel)] border border-rule bg-surface p-4 shadow-xl transition-[top,left,bottom] duration-200"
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
