"use client";

import { useEffect, useRef } from "react";
import { rememberRevealOrigin } from "@/lib/view-transitions";

/**
 * Page-wide motion for the landing page, in one place so sections can stay
 * server components and opt in with data attributes:
 *
 * - `data-scroll`: gets `--sp` (0 as its top enters the viewport bottom, 1 as
 *   its bottom leaves the top) and `--enter` (0 to 1 while its top travels from
 *   the viewport bottom to the middle). CSS turns these into parallax and scrubs.
 * - `data-spotlight`: gets `--mx`/`--my` pointer coordinates for a cursor glow.
 * - `data-tilt`: leans slightly toward the pointer.
 *
 * Also renders the reading-progress bar. Does nothing with reduced motion.
 */
export function LandingEffects() {
  const barRef = useRef<HTMLDivElement>(null);

  // The workspace opens as a circle growing from the last place you pressed.
  useEffect(() => {
    const onDown = (e: PointerEvent) => rememberRevealOrigin(e.clientX, e.clientY);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const el = document.activeElement;
      if (!(el instanceof HTMLElement)) return;
      const r = el.getBoundingClientRect();
      rememberRevealOrigin(r.left + r.width / 2, r.top + r.height / 2);
    };
    document.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Scroll values glide toward their targets instead of jumping in wheel-sized
    // steps. Each frame reads every rect first, then writes, so the browser lays
    // out once per frame rather than once per section.
    const EASE = 0.14;
    const EPS = 0.0005;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-scroll]"));
    const state = new Map<HTMLElement, { sp: number; enter: number; tsp: number; tenter: number }>();
    let progress = 0;
    let targetProgress = 0;
    let frame = 0;

    // Page positions come from layout (offsetTop), which ignores transforms, so
    // the effects never feed back into their own measurements. They are cached
    // and refreshed only when the page's size changes; scrolling reads nothing.
    let boxes: { el: HTMLElement; top: number; height: number }[] = [];
    let docHeight = 1;
    const layout = () => {
      boxes = els.map((el) => {
        let top = 0;
        for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
        return { el, top, height: el.offsetHeight };
      });
      docHeight = document.documentElement.scrollHeight;
    };

    const measure = () => {
      const vh = window.innerHeight;
      const y = window.scrollY;
      targetProgress = y / Math.max(1, docHeight - vh);
      for (const { el, top, height } of boxes) {
        const rectTop = top - y;
        const tsp = Math.min(1, Math.max(0, (vh - rectTop) / (vh + height)));
        const tenter = Math.min(1, Math.max(0, (vh - rectTop) / (vh * 0.5)));
        const s = state.get(el);
        if (s) {
          s.tsp = tsp;
          s.tenter = tenter;
        } else {
          state.set(el, { sp: tsp, enter: tenter, tsp, tenter });
        }
      }
    };

    const write = (snap: boolean) => {
      let moving = false;
      const step = (from: number, to: number) => {
        const next = snap ? to : from + (to - from) * EASE;
        if (Math.abs(to - next) < EPS) return to;
        moving = true;
        return next;
      };
      progress = step(progress, targetProgress);
      barRef.current?.style.setProperty("--progress", progress.toFixed(4));
      for (const [el, s] of state) {
        const sp = step(s.sp, s.tsp);
        const enter = step(s.enter, s.tenter);
        if (sp !== s.sp || snap) el.style.setProperty("--sp", sp.toFixed(4));
        if (enter !== s.enter || snap) el.style.setProperty("--enter", enter.toFixed(4));
        s.sp = sp;
        s.enter = enter;
      }
      return moving;
    };

    const tick = () => {
      frame = 0;
      if (write(false)) frame = requestAnimationFrame(tick);
    };
    const schedule = () => {
      measure();
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const relayout = () => {
      layout();
      schedule();
    };
    layout();
    measure();
    write(true);
    const resizeObserver = new ResizeObserver(relayout);
    resizeObserver.observe(document.body);
    window.addEventListener("scroll", schedule, { passive: true });

    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const onPointerMove = (e: PointerEvent) => {
      const target = e.target as Element | null;
      const spot = target?.closest<HTMLElement>("[data-spotlight]");
      if (spot) {
        const r = spot.getBoundingClientRect();
        spot.style.setProperty("--mx", `${e.clientX - r.left}px`);
        spot.style.setProperty("--my", `${e.clientY - r.top}px`);
      }
      const tilt = target?.closest<HTMLElement>("[data-tilt]");
      if (tilt && finePointer) {
        const r = tilt.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        tilt.style.setProperty("--rx", `${(-y * 5).toFixed(2)}deg`);
        tilt.style.setProperty("--ry", `${(x * 6).toFixed(2)}deg`);
      }
    };
    const onPointerOut = (e: PointerEvent) => {
      const tilt = (e.target as Element | null)?.closest<HTMLElement>("[data-tilt]");
      if (tilt && !tilt.contains(e.relatedTarget as Node | null)) {
        tilt.style.setProperty("--rx", "0deg");
        tilt.style.setProperty("--ry", "0deg");
      }
    };
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerout", onPointerOut, { passive: true });

    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      resizeObserver.disconnect();
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerout", onPointerOut);
    };
  }, []);

  return <div ref={barRef} aria-hidden="true" className="scroll-progress" />;
}
