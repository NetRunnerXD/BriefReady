import { ViewTransition } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Workspace",
  robots: { index: false, follow: false },
};

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  // Opens as a circle from where you pressed on the landing page (see globals.css).
  // The layout mounts only when you arrive, so moving between stages never replays it.
  return (
    <ViewTransition enter={{ "to-workspace": "workspace-in", default: "none" }} default="none">
      {children}
    </ViewTransition>
  );
}
