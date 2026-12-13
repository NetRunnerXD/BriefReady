"use client";

import { cn } from "@/lib/cn";
import type { SaveState } from "@/types/project";
import type { SyncStatus } from "@/lib/projects/useProjectSync";

/** Where the open project is saved: this browser, the account, or on its way there. */
export function SaveIndicator({
  saveState,
  signedIn,
  syncStatus,
  localOnly,
  onMoveToAccount,
  onRetry,
}: {
  saveState: SaveState;
  signedIn: boolean;
  syncStatus: SyncStatus;
  localOnly: boolean;
  onMoveToAccount: () => void;
  onRetry: () => void;
}) {
  let tone: "ok" | "busy" | "bad";
  let label: string;
  let action: { text: string; onClick: () => void } | null = null;

  if (saveState === "failed") {
    tone = "bad";
    label = "Couldn't save";
  } else if (!signedIn) {
    tone = saveState === "saved" ? "ok" : "busy";
    label = saveState === "saved" ? "Saved in this browser" : "Saving…";
  } else if (localOnly) {
    tone = "ok";
    label = "In this browser only";
    action = { text: "Move to account", onClick: onMoveToAccount };
  } else if (saveState !== "saved" || syncStatus === "syncing") {
    tone = "busy";
    label = "Syncing…";
  } else if (syncStatus === "offline") {
    tone = "busy";
    label = "Offline, will sync";
  } else if (syncStatus === "error") {
    tone = "bad";
    label = "Couldn't sync";
    action = { text: "Retry", onClick: onRetry };
  } else {
    tone = "ok";
    label = "Saved to your account";
  }

  return (
    // "Saved" can wait for room on wide screens; a problem always shows.
    <span
      className={cn(
        "shrink-0 items-center gap-1.5 px-2 text-[14px] whitespace-nowrap text-graphite",
        tone === "bad" ? "inline-flex" : "hidden xl:inline-flex"
      )}
    >
      <span
        aria-hidden="true"
        className={cn("h-1.5 w-1.5 rounded-full", tone === "ok" ? "bg-confirmed" : tone === "bad" ? "bg-missing" : "bg-unclear")}
      />
      <span aria-live="polite">{label}</span>
      {action && (
        <button type="button" onClick={action.onClick} className="font-semibold text-action hover:underline">
          {action.text}
        </button>
      )}
    </span>
  );
}
