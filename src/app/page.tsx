import { ViewTransition } from "react";
import { LandingNavbar } from "@/components/landing/LandingNavbar";
import { HeroSection } from "@/components/landing/HeroSection";
import { AgentSection } from "@/components/landing/AgentSection";
import { MarkupStory } from "@/components/landing/MarkupStory";
import { ProblemLedger } from "@/components/landing/ProblemLedger";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { WhatYouGet } from "@/components/landing/WhatYouGet";
import { PrivacyAndFaq } from "@/components/landing/PrivacyAndFaq";
import { FinalCta } from "@/components/landing/FinalCta";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { LandingEffects } from "@/components/landing/LandingEffects";

export default function LandingPage() {
  return (
    // Sinks back while the workspace opens over it (see the to-workspace rules in globals.css).
    <ViewTransition exit={{ "to-workspace": "landing-out", default: "none" }} default="none">
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <a
        href="#main"
        className="sr-only z-[60] rounded-[var(--radius-control)] bg-surface px-3 py-2 text-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <LandingEffects />
      <LandingNavbar />
      <main id="main" className="flex-1">
        <HeroSection />
        <AgentSection />
        <MarkupStory />
        <ProblemLedger />
        <HowItWorks />
        <WhatYouGet />
        <PrivacyAndFaq />
        <FinalCta />
      </main>
      <LandingFooter />
    </div>
    </ViewTransition>
  );
}
