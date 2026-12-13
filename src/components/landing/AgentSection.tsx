"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Clock, Mail, PenLine, Reply, ShieldCheck } from "lucide-react";
import { SectionIntro } from "@/components/landing/SectionIntro";

type Step = { icon: typeof Mail; who: "Agent" | "Client"; text: string; send?: boolean };

/** One run of the agent, in the order it happens. An example, not a log of real data. */
const RUN: Step[] = [
  { icon: Mail, who: "Agent", send: true, text: "Emailed Dana the 3 open questions: launch date, budget range, who writes the copy." },
  { icon: Reply, who: "Client", text: "Dana answered 2 of 3. Launch is 14 March, budget up to $8k." },
  { icon: PenLine, who: "Agent", text: "Updated the brief: 2 requirements moved from unclear to confirmed." },
  { icon: Mail, who: "Agent", send: true, text: "Followed up on the last question, the copywriting." },
  { icon: Check, who: "Client", text: "Dana signed off the brief." },
];

const LEVELS = [
  { name: "Observe", body: "It suggests the next step. Nothing is sent." },
  { name: "Approve each step", body: "It drafts every email and update. You approve before anything goes out." },
  { name: "Routine steps", body: "Follow-ups go out on their own. Brief changes still wait for you." },
  { name: "Full loop", body: "It emails, reads the answers and updates the brief until sign-off." },
];

/** What the chosen level means for one step of the run: does it go ahead, or wait for you? */
function gate(level: number, step: Step): string | null {
  if (step.who === "Client") return null;
  if (level === 0) return "Suggested";
  if (level === 1) return "Waiting for you";
  if (level === 2 && !step.send) return "Waiting for you";
  return null;
}

/** The agent's mark: a glowing core inside a slowly turning ring, with a spark that orbits it. */
export function AgentOrb({ size = 44, busy = false }: { size?: number; busy?: boolean }) {
  return (
    <span className="agent-orb relative inline-flex shrink-0" style={{ width: size, height: size }} aria-hidden="true">
      <span className="agent-orb-ring absolute inset-0 rounded-full" />
      <span className="absolute inset-[3px] rounded-full bg-[var(--hero-deep)]" />
      <span className={`agent-orb-core absolute inset-[22%] rounded-full ${busy ? "is-busy" : ""}`} />
      <span className="agent-orb-spark absolute inset-0" />
    </span>
  );
}

export function AgentSection() {
  const ref = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(false);
  const [shown, setShown] = useState(0); // how many steps of the run are on screen
  const reduced = useRef(false);
  const [level, setLevel] = useState(3);
  const [picked, setPicked] = useState(false); // the visitor chose a level, so stop cycling

  // Start once the section is on screen; with reduced motion, show everything at once.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Play the run one step at a time, with a typing pause before each, then start over.
  useEffect(() => {
    if (!inView) return;
    let t: ReturnType<typeof setTimeout>;
    if (reduced.current) {
      // No motion: the whole run at once, and the levels stay put.
      t = setTimeout(() => {
        setShown(RUN.length);
        setPicked(true);
      }, 0);
    } else if (shown < RUN.length) {
      t = setTimeout(() => setShown((n) => n + 1), shown === 0 ? 700 : 1500);
    } else {
      t = setTimeout(() => setShown(0), 4200);
    }
    return () => clearTimeout(t);
  }, [inView, shown]);

  // Walk through the levels until the visitor picks one.
  useEffect(() => {
    if (!inView || picked) return;
    const t = setInterval(() => setLevel((l) => (l + 1) % LEVELS.length), 3800);
    return () => clearInterval(t);
  }, [inView, picked]);

  const done = shown === RUN.length;
  // While the next step is on its way, the agent shows it's working.
  const typing = inView && !done;

  return (
    <section
      id="agent"
      ref={ref}
      aria-labelledby="agent-heading"
      className="agent-stage relative isolate scroll-mt-16 overflow-hidden border-b border-rule bg-paper"
    >

      <div className="mx-auto grid w-full max-w-6xl gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16 lg:py-28">
        <div>
          <SectionIntro id="agent-heading" title="An AI agent does the back-and-forth">
            Once the brief has open questions, the agent emails your client, reads the replies and folds the answers
            back into the brief. It keeps going until the client signs off.
          </SectionIntro>

          <div className="mt-10">
            <h3 className="text-[15px] font-semibold text-ink">You decide how much it does on its own</h3>
            <div role="radiogroup" aria-label="Agent autonomy" className="relative mt-4 flex flex-col gap-1.5">
              {LEVELS.map((l, i) => {
                const on = i === level;
                return (
                  <button
                    key={l.name}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setLevel(i);
                      setPicked(true);
                    }}
                    className={`agent-level group relative flex w-full gap-4 overflow-hidden rounded-[var(--radius-panel)] border px-4 py-3 text-left transition-all duration-500 ${
                      on
                        ? "border-rule bg-surface"
                        : "border-transparent hover:border-rule hover:bg-surface/60"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums transition-colors duration-500 ${
                        on ? "bg-action text-white" : "border border-rule-strong text-ink"
                      }`}
                    >
                      {i + 1}
                    </span>
                    <span>
                      <span className="block text-[15px] font-semibold text-ink">{l.name}</span>
                      <span className="block text-[15px] leading-relaxed text-graphite">{l.body}</span>
                    </span>
                    {on && !picked && <span key={`p${level}`} className="agent-level-timer absolute bottom-0 left-0 h-0.5 bg-action" />}
                  </button>
                );
              })}
            </div>
            <p className="mt-4 flex items-start gap-2 text-[14px] leading-relaxed text-graphite">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-action" aria-hidden="true" />
              It only writes to the addresses you allow, and you can pause it at any time.
            </p>
          </div>
        </div>

        <div className="relative self-start lg:sticky lg:top-24">
          <figure className="relative overflow-hidden rounded-[var(--radius-panel)] border border-rule bg-surface shadow-[0_24px_60px_-32px_rgb(26_31_43/0.35)]">
            <div className="relative flex items-center gap-3 overflow-hidden border-b border-rule px-5 py-4">
              <AgentOrb busy={typing} />
              <div className="relative min-w-0 flex-1">
                <p className="text-[15px] font-semibold text-ink">Bakery website</p>
                <p className="text-[13px] text-graphite" aria-live="polite">
                  {done ? "Brief signed off" : typing ? "Agent is working…" : "Agent activity"}
                </p>
              </div>
              <span
                className={`relative inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors duration-500 ${
                  done ? "bg-confirmed-wash text-confirmed" : "bg-action-soft text-action"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${done ? "bg-confirmed" : "agent-live-dot bg-action"}`} />
                {done ? "Done" : "Live"}
              </span>
            </div>

            <ol className="relative min-h-[392px] px-5 py-5">
              <span aria-hidden="true" className="absolute top-9 bottom-9 left-[36px] w-px bg-rule" />
              <span
                aria-hidden="true"
                className="absolute top-9 left-[36px] w-px bg-gradient-to-b from-action to-confirmed transition-[height] duration-700 ease-out"
                style={{ height: `calc((100% - 72px) * ${Math.max(0, shown - 1) / (RUN.length - 1)})` }}
              />
              {RUN.map((step, i) => {
                const visible = i < shown;
                const latest = i === shown - 1;
                const wait = gate(level, step);
                const Icon = step.icon;
                return (
                  <li
                    key={i}
                    className={`relative flex gap-4 py-2.5 transition-all duration-500 ease-out ${
                      visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"
                    }`}
                  >
                    <span
                      className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
                        step.who === "Client"
                          ? "border-confirmed/30 bg-confirmed-wash text-confirmed"
                          : "border-action/25 bg-action-soft text-action"
                      } ${latest ? "agent-ping" : ""}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 pt-0.5">
                      <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-graphite">
                        {step.who}
                        {wait && (
                          <span
                            key={`${level}-${i}`}
                            className="agent-chip inline-flex items-center gap-1 rounded-full bg-unclear-wash px-2 py-px text-[11px] font-semibold text-unclear"
                          >
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {wait}
                          </span>
                        )}
                      </p>
                      <p className="text-[15px] leading-snug text-ink">{step.text}</p>
                    </div>
                  </li>
                );
              })}
              {typing && (
                <li
                  className="absolute left-5 flex items-center gap-4 py-2.5"
                  style={{ top: `calc(20px + ${shown} * 76px)` }}
                  aria-hidden="true"
                >
                  <span className="flex h-8 w-8 items-center justify-center">
                    <AgentOrb size={24} busy />
                  </span>
                  <span className="flex gap-1 rounded-full bg-sunk px-3 py-2">
                    <span className="agent-dot" />
                    <span className="agent-dot" style={{ animationDelay: "0.15s" }} />
                    <span className="agent-dot" style={{ animationDelay: "0.3s" }} />
                  </span>
                </li>
              )}
            </ol>
            <figcaption className="border-t border-rule px-5 py-3 text-[13px] text-graphite">
              An example run on the <span className="font-semibold text-ink">{LEVELS[level].name}</span> setting.
            </figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
