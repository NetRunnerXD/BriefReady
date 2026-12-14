import Link from "next/link";
import { Wordmark } from "@/components/landing/Wordmark";
import { NAV_LINKS } from "@/components/landing/nav-links";
import { TO_WORKSPACE } from "@/lib/view-transitions";

export function LandingFooter() {
  return (
    <footer className="bg-paper">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-5 py-12 sm:px-8 md:flex-row md:items-start md:justify-between">
        <div>
          <Wordmark />
          <p className="mt-2 text-[15px] text-graphite">Clear requirements before the first line of code.</p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-3 text-[15px]">
          {NAV_LINKS.map((l) => (
            <a key={l.href} href={l.href} className="text-graphite hover:text-ink">
              {l.label}
            </a>
          ))}
          <Link href="/workspace" transitionTypes={TO_WORKSPACE} className="text-graphite hover:text-ink">
            Workspace
          </Link>
        </nav>
      </div>
      <div className="mx-auto flex w-full max-w-6xl flex-wrap gap-x-6 gap-y-2 px-5 pb-10 text-[13px] text-graphite sm:px-8">
        <span>© 2026 BriefReady</span>
        <Link href="/privacy" className="hover:text-ink">
          Privacy policy
        </Link>
        <Link href="/terms" className="hover:text-ink">
          Terms of use
        </Link>
      </div>
    </footer>
  );
}
