import { Reveal } from "@/components/landing/Reveal";
import { SectionIntro } from "@/components/landing/SectionIntro";

const STEPS = [
  {
    title: "Paste the request",
    body: "Drop in the email, WhatsApp thread or your call notes, as messy as they arrived. Up to 15,000 characters.",
  },
  {
    title: "Check what's solid",
    body: "Every requirement is marked confirmed, unclear or missing. Confirmed ones show the exact line from the client, so you can check them yourself.",
  },
  {
    title: "Let the agent close the gaps",
    body: "The AI agent emails the ranked questions, reads the answers and updates the brief. Export it, or share a link for the client to sign off.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-heading" className="scroll-mt-16 border-b border-rule bg-surface">
      <div className="mx-auto w-full max-w-6xl px-5 py-20 sm:px-8 lg:py-28">
        <SectionIntro id="how-heading" title="From first message to signed-off brief" />

        <ol className="relative mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
          <Reveal aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 hidden md:block">
            <div className="rail-draw h-0.5 -translate-y-px bg-action" />
          </Reveal>
          {STEPS.map((step, i) => (
            <Reveal as="li" key={step.title} delay={0.15 + i * 0.18} className="relative border-l border-rule-strong pl-6 md:border-t md:border-l-0 md:pt-6 md:pl-0">
              <span className="absolute -left-[13px] top-0 flex h-[26px] w-[26px] items-center justify-center z-10 rounded-full border border-rule-strong bg-surface text-[13px] font-semibold text-ink tabular-nums md:-top-[13px] md:left-0">
                {i + 1}
              </span>
              <h3 className="text-[21px] font-semibold tracking-[-0.01em] text-ink">{step.title}</h3>
              <p className="mt-2 max-w-[34ch] text-[16px] leading-relaxed text-graphite">{step.body}</p>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}
