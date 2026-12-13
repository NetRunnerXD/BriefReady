import { Reveal } from "@/components/landing/Reveal";
import { Plus } from "lucide-react";
import { SectionIntro } from "@/components/landing/SectionIntro";
import { PrivacyAccountDetail } from "@/components/landing/AccountAware";

const PRIVACY: Array<{ term: string; detail: React.ReactNode }> = [
  {
    term: "No account needed",
    detail: <PrivacyAccountDetail />,
  },
  {
    term: "Where your text goes",
    detail:
      "The message you paste is sent to the AI provider this server is set up with (Gemini or an OpenAI-compatible model) only to produce the analysis. The workspace shows which one ran.",
  },
  {
    term: "Without an AI key",
    detail: "If no provider is configured, a rule-based analyzer runs instead. Your text never leaves the server.",
  },
  {
    term: "Share links",
    detail: "When you create a client review link, a copy of the brief is stored so your client can open it. Links expire 14 days after their last update.",
  },
];

const FAQ = [
  {
    q: "What kinds of messages can I paste?",
    a: "Emails, WhatsApp or Slack threads, meeting notes, or a short proposal, up to 15,000 characters. It doesn't need to be tidy.",
  },
  {
    q: "How do I know a requirement wasn't made up?",
    a: "A requirement is only marked confirmed when it comes with an exact quote from your message, and that quote is checked against the original text on the server. Click any requirement to see the line it came from.",
  },
  {
    q: "What counts as unclear?",
    a: "Wording that different people would read differently, like “modern”, “simple” or “quickly”. Missing means a decision the project needs that the message never mentions, like budget or a launch date.",
  },
  {
    q: "Will the AI agent email my client without asking?",
    a: "Only if you let it. By default it drafts each email and waits for your approval. You can allow routine follow-ups, or turn on full autonomy. It only writes to the addresses you list, and you can pause it at any time.",
  },
  {
    q: "Can I send the questions straight to my client?",
    a: "Yes. The questions are written to be client-ready and ranked high, medium or low. You can copy them straight into your own email.",
  },
  {
    q: "What happens when the client answers?",
    a: "Add the answer to a question and BriefReady proposes the change to the requirement. Nothing updates until you approve it, and every change is kept in the history.",
  },
  {
    q: "Can I talk to it instead of typing?",
    a: "Yes. The project assistant takes voice or text in your browser, so you can recap a call and review the edits it suggests.",
  },
  {
    q: "What can I export?",
    a: "The brief as Markdown, Word or a printable PDF, plus user stories and test cases built from the confirmed requirements.",
  },
];

export function PrivacyAndFaq() {
  return (
    <>
      <section id="privacy" aria-labelledby="privacy-heading" className="scroll-mt-16 border-b border-rule bg-surface">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-12 lg:py-28">
          <div className="lg:col-span-5">
            <SectionIntro id="privacy-heading" title="Client conversations are private. Here's exactly what happens to them." />
          </div>
          <Reveal as="dl" delay={0.1} className="divide-y divide-rule border-y border-rule lg:col-span-7">
            {PRIVACY.map((item) => (
              <div key={item.term} className="grid gap-1 py-5 sm:grid-cols-[11rem_1fr] sm:gap-6">
                <dt className="text-[16px] font-semibold text-ink">{item.term}</dt>
                <dd className="text-[16px] leading-relaxed text-graphite">{item.detail}</dd>
              </div>
            ))}
          </Reveal>
        </div>
      </section>

      <section id="faq" aria-labelledby="faq-heading" className="scroll-mt-16 border-b border-rule">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-12 lg:py-28">
          <div className="lg:col-span-5">
            <SectionIntro id="faq-heading" title="Questions people ask first" />
          </div>
          <Reveal delay={0.1} className="border-t border-rule lg:col-span-7">
            {FAQ.map((item) => (
              <details key={item.q} className="group border-b border-rule">
                <summary className="flex cursor-pointer items-center justify-between gap-6 py-5 text-[17px] font-semibold text-ink">
                  {item.q}
                  <Plus
                    className="h-5 w-5 shrink-0 text-graphite transition-transform group-open:rotate-45"
                    aria-hidden="true"
                  />
                </summary>
                <p className="max-w-[62ch] pb-6 text-[16px] leading-relaxed text-graphite">{item.a}</p>
              </details>
            ))}
          </Reveal>
        </div>
      </section>
    </>
  );
}
