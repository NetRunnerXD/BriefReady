"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CloudUpload, LogOut, UserRound } from "lucide-react";
import { cn } from "@/lib/cn";
import type { AccountState } from "@/lib/account/useAccount";

/**
 * The header's account control. Nothing for a server without accounts; "Sign in to
 * sync" for a guest; the initial and a small menu when signed in.
 */
export function AccountMenu({ account, onSignOut }: { account: AccountState; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (account.status === "guest") {
    return (
      <Link
        href="/signin?next=/workspace"
        className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] px-2.5 text-[14px] font-semibold text-action hover:bg-sunk"
      >
        <CloudUpload className="h-4 w-4" aria-hidden="true" />
        <span className="hidden xl:inline">Sign in to sync</span>
        <span className="xl:hidden">Sign in</span>
      </Link>
    );
  }
  if (account.status !== "signed_in") return null;

  const { user } = account;
  const initial = (user.name || user.email).trim().charAt(0).toUpperCase();

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Account: ${user.email}`}
        className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-full bg-action text-[14px] font-semibold text-action-ink hover:bg-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        {initial}
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Account"
          className="absolute top-full right-0 z-50 mt-2 w-64 rounded-[var(--radius-panel)] border border-rule bg-surface p-1.5 shadow-overlay"
        >
          <div className="px-2.5 py-2">
            <p className="truncate text-[14px] font-semibold text-ink">{user.name}</p>
            <p className="truncate text-[14px] text-graphite">{user.email}</p>
          </div>
          <div className="my-1 border-t border-rule" />
          <Link
            role="menuitem"
            href="/account"
            className={cn(
              "flex items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-[14px] text-ink hover:bg-sunk"
            )}
          >
            <UserRound className="h-4 w-4 text-graphite" aria-hidden="true" />
            Account and data
          </Link>
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[14px] text-ink hover:bg-sunk"
          >
            <LogOut className="h-4 w-4 text-graphite" aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
