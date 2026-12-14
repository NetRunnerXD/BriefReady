"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TO_WORKSPACE } from "@/lib/view-transitions";
import {
  ArrowRight,
  FileText,
  ListChecks,
  MailCheck,
  Receipt,
} from "lucide-react";
import { Ridges } from "@/components/landing/Ridges";
import { SAMPLE_BAKERY_REQUEST } from "@/lib/sample-request";

const PREFILL_KEY = "briefready_prefill_request";
const WORD = "BRIEFREADY";

const OUTPUTS = [
  { icon: FileText, label: "Clear brief" },
  { icon: ListChecks, label: "Ranked questions" },
  { icon: Receipt, label: "Quotable scope" },
  { icon: MailCheck, label: "Client sign-off" },
];

export function HeroSection() {
  const router = useRouter();
  const heroRef = useRef<HTMLElement>(null);
  // Pending only while the navigation runs, so the button is ready again if you come back.
  const [submitting, startOpening] = useTransition();

  // Scroll-driven depth: publish how far the hero has scrolled away as --p (0 to 1).
  useEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const update = () => {
      const progress = Math.min(
        1,
        Math.max(0, window.scrollY / Math.max(1, hero.offsetHeight)),
      );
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
    // Opens the workspace with a sample request filled in, so there's something to see straight away.
    const text = SAMPLE_BAKERY_REQUEST;
    try {
      window.sessionStorage.setItem(PREFILL_KEY, text);
    } catch {
      // Storage can be blocked; the workspace still opens.
    }
    startOpening(() => router.push("/workspace", { transitionTypes: TO_WORKSPACE }));
  };

  return (
    <section
      id="hero"
      ref={heroRef}
      aria-labelledby="hero-heading"
      className="relative isolate flex min-h-[100svh] flex-col overflow-hidden bg-[var(--hero-deep)] text-white"
    >
      {/* Horizon: the wordmark rises from behind the ridges, then sinks back as you scroll. */}
      <div className="hero-sky relative min-h-[220px] flex-1 pt-16">
        <div
          aria-hidden="true"
          className="parallax absolute inset-x-0 top-[30%] flex justify-center px-3 select-none sm:top-[29%]"
          style={
            {
              "--shift": "190px",
              opacity: "calc(1 - var(--p, 0) * 1.4)",
            } as React.CSSProperties
          }
        >
          <span className="font-display text-[clamp(2.6rem,min(14.6vw,calc((100svh-260px)*0.4)),15rem)] leading-[0.82] font-bold tracking-[-0.05em] whitespace-nowrap text-white">
            {WORD.split("").map((letter, i) => (
              <span
                key={i}
                className="hero-letter"
                style={{ "--i": i } as React.CSSProperties}
              >
                {letter}
              </span>
            ))}
          </span>
        </div>
        <Ridges className="h-[64%]" />
      </div>

      <div className="relative mx-auto w-full max-w-7xl shrink-0 px-5 pt-2 pb-16 sm:px-8 lg:pb-24">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between sm:gap-10">
          <div>
            <h1
              id="hero-heading"
              className="hero-fade text-[clamp(1.9rem,min(4.6vw,6.2svh),3.6rem)] leading-[1.06] font-semibold tracking-[-0.03em]"
              style={{ "--d": "0.85s" } as React.CSSProperties}
            >
              <span className="sm:whitespace-nowrap">
                Turn vague client requests
              </span>{" "}
              <br className="hidden sm:block" />
              <span className="sm:whitespace-nowrap">
                into signed-off specs.
              </span>
            </h1>
            <p
              className="hero-fade mt-4 max-w-[52ch] text-[clamp(0.95rem,1.2vw,1.1rem)] leading-relaxed text-[var(--hero-muted)]"
              style={{ "--d": "0.95s" } as React.CSSProperties}
            >
              Get a clear brief, ranked client questions and a scope you can
              quote from. Our AI agent chases the answers until the client signs
              off.
            </p>
          </div>

          <div className="flex flex-col items-stretch gap-5">
            <button
              type="button"
              onClick={submit}
              disabled={submitting}
              className="hero-fade group inline-flex h-13 w-full shrink-0 items-center justify-center gap-2 rounded-full bg-[#2f6bff] px-8 text-[16px] font-semibold text-white transition-colors hover:bg-[#4a7fff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-70"
              style={{ "--d": "1s" } as React.CSSProperties}
            >
              {submitting ? "Opening workspace" : "Go to Workspace"}
              <ArrowRight
                className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>
            <ul
              className="hero-fade grid grid-cols-2 gap-x-6 gap-y-2.5 text-[14px] text-[var(--hero-muted)]"
              style={{ "--d": "1.1s" } as React.CSSProperties}
            >
              {OUTPUTS.map(({ icon: Icon, label }) => (
                <li key={label} className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-white/6 text-white">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  {label}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
