"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { ThemeSwitcher } from "@/components/theme/ThemeProvider";
import { ButtonLink } from "@/components/ui/Button";
import { Wordmark } from "@/components/landing/Wordmark";
import { NAV_LINKS } from "@/components/landing/nav-links";
import { NavAccountLink } from "@/components/landing/AccountAware";
import { TO_WORKSPACE } from "@/lib/view-transitions";


export function LandingNavbar() {
  const [scrolled, setScrolled] = useState(false);
  const [onHero, setOnHero] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
      const hero = document.getElementById("hero");
      setOnHero(hero ? hero.getBoundingClientRect().bottom > 64 : false);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Mobile menu: Escape closes, Tab stays inside the open menu.
  useEffect(() => {
    if (!mobileOpen) return;
    const menu = menuRef.current;
    menu?.querySelector<HTMLElement>("a,button")?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        toggleRef.current?.focus();
        return;
      }
      if (e.key !== "Tab" || !menu) return;
      const items = Array.from(menu.querySelectorAll<HTMLElement>("a,button"));
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const inverse = onHero && !mobileOpen;

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 border-b transition-[background-color,border-color] duration-300 ${
        inverse
          ? scrolled
            ? "border-white/10 bg-[var(--hero-top)]/85"
            : "border-transparent bg-transparent"
          : "border-rule bg-paper"
      }`}
    >
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link href="/" aria-label="BriefReady home" className="rounded-[var(--radius-control)]">
          <Wordmark tone={inverse ? "inverse" : "ink"} />
        </Link>

        <nav aria-label="Page sections" className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={`rounded-[var(--radius-control)] px-3 py-2 text-[15px] transition-colors ${
                inverse ? "text-white/80 hover:text-white" : "text-graphite hover:text-ink"
              }`}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-1.5">
          <ThemeSwitcher compact tone={inverse ? "inverse" : "default"} />
          <NavAccountLink inverse={inverse} className="hidden sm:inline-flex" />
          {inverse ? (
            <Link
              href="/workspace"
              transitionTypes={TO_WORKSPACE}
              className="hidden h-9 items-center rounded-full border border-white/35 px-4 text-[14px] font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:inline-flex"
            >
              Open workspace
            </Link>
          ) : (
            <ButtonLink href="/workspace" transitionTypes={TO_WORKSPACE} variant="secondary" size="sm" className="hidden sm:inline-flex">
              Open workspace
            </ButtonLink>
          )}
          <button
            ref={toggleRef}
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            aria-controls="mobile-menu"
            className={`inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] md:hidden ${
              inverse ? "text-white hover:bg-white/10" : "text-ink hover:bg-sunk"
            }`}
          >
            {mobileOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div ref={menuRef} id="mobile-menu" className="border-t border-rule bg-paper px-5 pb-5 md:hidden">
          <nav aria-label="Page sections" className="flex flex-col py-2">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="border-b border-rule py-3 text-[17px] text-ink last:border-b-0"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <ButtonLink href="/workspace" transitionTypes={TO_WORKSPACE} className="w-full" onClick={() => setMobileOpen(false)}>
            Open workspace
          </ButtonLink>
          <NavAccountLink inverse={false} className="mt-2 flex w-full justify-center" />
        </div>
      )}
    </header>
  );
}
