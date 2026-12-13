"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckSquare, ChevronDown, FileText, HelpCircle, ListChecks } from "lucide-react";
import { Ridges } from "@/components/landing/Ridges";
import { SAMPLE_BAKERY_REQUEST } from "@/lib/sample-request";

const PREFILL_KEY = "briefready_prefill_request";
const WORD = "BRIEFREADY";

/** Sample messages used when the visitor leaves the message box empty. */
const SAMPLES: Record<string, string> = {
  Website: SAMPLE_BAKERY_REQUEST,
  "Mobile app":
    "Looking to build an iOS and Android fitness coaching app. Users should log daily workouts, watch short form-check videos, and message their assigned coach. We need push notifications for workout reminders and a clean dark-mode-friendly interface.",
  "Web platform":
    "We need a modern B2B client portal with role-based access, an analytics dashboard, Stripe billing, and automated PDF reporting. It has to be ready before our next funding round.",
  "Online store":
    "We need an online store for our specialty coffee roastery. Customers should be able to browse single-origin beans, select grind size and subscription frequency, and pay via Stripe or Apple Pay. We also need an admin dashboard to manage inventory and shipping labels.",
};

const OUTPUTS = [
  { icon: ListChecks, label: "Evidence-linked requirements" },
  { icon: HelpCircle, label: "Clarification questions" },
  { icon: CheckSquare, label: "Deliverables checklist" },
  { icon: FileText, label: "Project brief and 15-section SRS export" },
];

export function HeroSection() {
  const router = useRouter();
  const heroRef = useRef<HTMLElement>(null);
  const [projectType, setProjectType] = useState<keyof typeof SAMPLES>("Website");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Scroll-driven depth: publish how far the hero has scrolled away as --p (0 to 1).
  useEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const update = () => {
      const progress = Math.min(1, Math.max(0, window.scrollY / Math.max(1, hero.offsetHeight)));
      hero.style.setProperty("--p", progress.toFixed(4));
    };
    // Scroll events already fire at most once per frame, so updating here is cheap.
    const onScroll = update;
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const submit = () => {
    const text = message.trim() || SAMPLES[projectType];
    setSubmitting(true);
    try {
      window.sessionStorage.setItem(PREFILL_KEY, text);
    } catch {
      // Storage can be blocked; the workspace still opens.
    }
    router.push("/workspace");
  };

  return (
    <section
      id="hero"
      ref={heroRef}
      aria-labelledby="hero-heading"
      className="relative isolate overflow-hidden bg-[var(--hero-deep)] text-white"
    >
      {/* Horizon: the wordmark rises from behind the ridges, then sinks back as you scroll. */}
      <div className="hero-sky relative h-[clamp(300px,46vw,600px)] pt-16">
        <div
          aria-hidden="true"
          className="parallax absolute inset-x-0 top-[30%] flex justify-center px-3 select-none sm:top-[29%]"
          style={{ "--shift": "190px", opacity: "calc(1 - var(--p, 0) * 1.4)" } as React.CSSProperties}
        >
          <span className="font-display text-[clamp(3.6rem,14.6vw,13rem)] leading-[0.82] font-bold tracking-[-0.05em] whitespace-nowrap text-white">
            {WORD.split("").map((letter, i) => (
              <span key={i} className="hero-letter" style={{ "--i": i } as React.CSSProperties}>
                {letter}
              </span>
            ))}
          </span>
        </div>
        <Ridges className="h-[64%]" />
      </div>

      <div className="relative mx-auto w-full max-w-7xl px-5 pb-12 sm:px-8 lg:pb-16">
        <div className="grid items-center gap-8 xl:grid-cols-12 xl:gap-10">
          <h1
            id="hero-heading"
            className="hero-fade text-[clamp(2rem,3.7vw,3.1rem)] leading-[1.06] font-semibold tracking-[-0.03em] text-balance xl:col-span-5"
            style={{ "--d": "0.85s" } as React.CSSProperties}
          >
            Turn vague client requests into signed-off specs.
          </h1>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            className="hero-fade flex flex-col gap-1 rounded-2xl border border-white/12 bg-[#06122e]/80 p-2 shadow-[0_24px_60px_-20px_rgb(2_8_24/0.7)] sm:flex-row sm:items-center sm:rounded-full sm:p-2 sm:pl-3 xl:col-span-7"
            style={{ "--d": "1s" } as React.CSSProperties}
          >
            <label className="relative flex flex-col rounded-xl px-3 py-2 transition-colors focus-within:bg-white/6 sm:w-40 sm:shrink-0 sm:rounded-full sm:py-1.5 sm:pl-4">
              <span className="text-[12px] font-medium text-[var(--hero-muted)]">Project type</span>
              <select
                value={projectType}
                onChange={(e) => setProjectType(e.target.value as keyof typeof SAMPLES)}
                className="appearance-none bg-transparent pr-6 text-[15px] font-semibold text-white focus:outline-none"
              >
                {Object.keys(SAMPLES).map((key) => (
                  <option key={key} value={key} className="bg-[#06122e] text-white">
                    {key}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 bottom-2.5 h-4 w-4 text-white/70 sm:bottom-2"
                aria-hidden="true"
              />
            </label>

            <span className="hidden h-9 w-px shrink-0 bg-white/15 sm:block" aria-hidden="true" />

            <label className="flex min-w-0 flex-1 flex-col rounded-xl px-3 py-2 transition-colors focus-within:bg-white/6 sm:rounded-full sm:py-1.5 sm:pl-4">
              <span className="text-[12px] font-medium text-[var(--hero-muted)]">Client message</span>
              <textarea
                rows={1}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder="Paste it, or leave blank for a sample"
                className="max-h-28 resize-none bg-transparent text-[15px] leading-snug text-white [field-sizing:content] placeholder:text-white/55 focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="group inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#2f6bff] px-6 text-[15px] font-semibold text-white transition-colors hover:bg-[#4a7fff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-70 sm:rounded-full"
            >
              {submitting ? "Opening workspace" : message.trim() ? "Analyze now" : "Try the sample"}
              <ArrowRight
                className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>
          </form>
        </div>

        <div
          className="hero-fade mt-12 flex flex-col gap-6 border-t border-[var(--hero-line)] pt-6 md:flex-row md:items-center md:justify-between"
          style={{ "--d": "1.15s" } as React.CSSProperties}
        >
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-[15px] font-semibold">What you get</span>
            <ul className="flex items-center gap-2">
              {OUTPUTS.map(({ icon: Icon, label }) => (
                <li
                  key={label}
                  title={label}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/6 text-white transition-colors hover:bg-white/14"
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">{label}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="max-w-[44ch] text-[15px] leading-relaxed text-[var(--hero-muted)]">
            Paste an email, chat or call notes. BriefReady flags what&apos;s vague or missing, and its AI agent
            emails the client, reads the answers and updates the brief until it&apos;s signed off.
          </p>
        </div>
      </div>
    </section>
  );
}
