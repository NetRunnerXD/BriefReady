"use client";

import { projectStatusLabel } from "@/lib/workspace/stages";
import { useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  FlaskConical,
  Link2,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import {
  downloadDocxFile,
  downloadTextFile,
  ExportFormat,
  ExportScope,
  generateExportContent,
  openPrintablePDFView,
} from "@/lib/export/document-generator";
import { cn } from "@/lib/cn";
import { copyToClipboard } from "@/lib/utils/export";
import { buildSharePayload } from "@/lib/share/payload";
import { fileSlug, projectDisplayName } from "@/lib/projects/display-name";
import { TestCaseItem, UserStoryItem, WorkspaceProject } from "@/types/project";

interface ExportShareTabProps {
  project: WorkspaceProject;
  onUpdateDevPrep: (
    userStories: UserStoryItem[],
    testCases: TestCaseItem[]
  ) => void;
  onUpdateShareToken: (token: string, ownerKey?: string) => void;
  /** Forgets the link locally after it was revoked on the server. */
  onRevokeShare: () => void;
  /** Pulls the client's latest responses into the workspace. */
}

export function ExportShareTab({
  project,
  onUpdateDevPrep,
  onUpdateShareToken,
  onRevokeShare,
}: ExportShareTabProps) {
  const [scope, setScope] = useState<ExportScope>("complete_srs");
  const [format, setFormat] = useState<ExportFormat>("markdown");
  const [generatingDevPrep, setGeneratingDevPrep] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [linkMessage, setLinkMessage] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareUrlRef = useRef<HTMLSpanElement>(null);
  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const copyShareLink = async (url: string) => {
    const result = await copyToClipboard(url);
    if (!result.ok && shareUrlRef.current) {
      // Select the link so it can be copied by hand.
      const range = document.createRange();
      range.selectNodeContents(shareUrlRef.current);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    setCopyState(result.ok ? "copied" : "failed");
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopyState("idle"), result.ok ? 2000 : 4000);
  };

  const preview = generateExportContent(project, scope);
  const shareUrl =
    typeof window !== "undefined" && project.shareToken
      ? `${window.location.origin}/review/${project.shareToken}`
      : "";

  const handleExport = () => {
    const slug = fileSlug(projectDisplayName(project));
    const scopeLabel = scope.replace(/_/g, "-");

    if (format === "markdown") {
      downloadTextFile(`${slug}-${scopeLabel}.md`, preview.markdown, "text/markdown");
    } else if (format === "txt") {
      downloadTextFile(`${slug}-${scopeLabel}.txt`, preview.text, "text/plain");
    } else if (format === "docx") {
      downloadDocxFile(`${slug}-${scopeLabel}.docx`, project, scope);
    } else if (format === "pdf") {
      const ok = openPrintablePDFView(project, scope);
      if (!ok) {
        setExportMessage("Your browser blocked the print window. Allow pop-ups for this site, then try again.");
      }
    }
  };

  const handleGenerateDevPrep = async () => {
    if (!project.analysis || project.analysis.requirements.length === 0) return;
    setGeneratingDevPrep(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/dev-prep/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectTitle: project.name,
          requirements: project.analysis.requirements,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        onUpdateDevPrep(json.userStories ?? [], json.testCases ?? []);
        setStatusMessage(
          `Made ${json.userStories?.length ?? 0} user stories and ${json.testCases?.length ?? 0} test cases.`
        );
      } else {
        setStatusMessage(typeof json?.error === "string" ? json.error : "Couldn't make them. Try again.");
      }
    } finally {
      setGeneratingDevPrep(false);
    }
  };

  const handleCreateShareLink = async () => {
    setSharing(true);
    setLinkMessage(null);
    try {
      const res = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          projectName: projectDisplayName(project),
          projectDescription: project.description,
          // Re-sharing after changes starts a new round of review.
          status: project.status === "changes_requested" ? "awaiting_review" : project.status,
          ...buildSharePayload(project),
          existingToken: project.shareToken,
          ownerKey: project.shareOwnerKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setLinkMessage(typeof json?.error === "string" ? json.error : "Couldn't create the review link. Try again.");
        return;
      }
      if (json.token) {
        onUpdateShareToken(json.token, json.ownerKey);
        setLinkMessage(
          project.shareToken && json.token !== project.shareToken
            ? "This link was replaced with a new, protected one. Send the client the new link below."
            : project.shareToken
            ? "Link updated. The client sees your changes, and their earlier answers are kept."
            : "Review link ready. Responses show up here and in Questions on their own."
        );
      }
    } finally {
      setSharing(false);
    }
  };

  const handleRevokeShareLink = async () => {
    if (!project.shareToken) return;
    if (typeof window !== "undefined" && !window.confirm("Revoke this review link? The client will no longer be able to open it.")) return;
    setRevoking(true);
    setLinkMessage(null);
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(project.shareToken)}`, {
        method: "DELETE",
        headers: project.shareOwnerKey ? { "X-Share-Owner-Key": project.shareOwnerKey } : {},
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLinkMessage(typeof json?.error === "string" ? json.error : "Couldn't revoke the link. Try again.");
        return;
      }
      onRevokeShare();
      setLinkMessage("Review link revoked.");
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Client Collaboration & Shareable Review */}
      <section className="rounded-2xl border border-rule bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-[17px] font-semibold text-ink">
              <ShieldCheck className="h-4 w-4 text-confirmed" />
              Client review link
            </h2>
            <p className="text-[14px] text-graphite">
              {project.shareToken ? (
                <>
                  Status: <strong>{projectStatusLabel(project.status)}</strong>. Send this link to your client. They
                  answer your questions and approve the brief on one page, without an account.
                </>
              ) : (
                "One link for your client to answer your questions and approve the brief. They don't need an account."
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={sharing}
              onClick={handleCreateShareLink}
              className="inline-flex items-center gap-1.5 rounded-lg bg-action px-3 py-1.5 text-[14px] font-semibold text-action-ink hover:bg-action-hover disabled:opacity-50"
            >
              {sharing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Link2 className="h-3.5 w-3.5" />
              )}
              {project.shareToken
                ? "Update the client's page"
                : "Create review link"}
            </button>
            {project.shareToken && (
              <button
                type="button"
                disabled={revoking}
                onClick={handleRevokeShareLink}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rule-strong px-3 py-1.5 text-[14px] font-medium text-ink hover:bg-sunk"
              >
                Revoke link
              </button>
            )}
          </div>
        </div>

        {project.shareToken && (
          <p className="mt-2 text-[13px] text-graphite">
            Changed the brief since you shared it? Use <strong>Update the client&apos;s page</strong>. Their answers are
            kept.
          </p>
        )}

        {linkMessage && (
          <p role="status" className="mt-3 text-[14px] font-medium text-action">
            {linkMessage}
          </p>
        )}

        {shareUrl && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-rule bg-sunk p-3 text-[14px]">
            <span ref={shareUrlRef} className="truncate font-mono text-action">{shareUrl}</span>
            <button
              type="button"
              onClick={() => void copyShareLink(shareUrl)}
              className={cn(
                "ml-auto inline-flex items-center gap-1 rounded-lg border bg-surface px-2.5 py-1 font-medium transition-colors",
                copyState === "copied"
                  ? "border-confirmed text-confirmed"
                  : copyState === "failed"
                    ? "border-missing text-missing"
                    : "border-rule-strong text-ink hover:bg-sunk"
              )}
            >
              {copyState === "copied" ? (
                <Check className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
              {copyState === "copied" ? "Copied" : copyState === "failed" ? "Press Ctrl+C to copy" : "Copy link"}
            </button>
            <span role="status" aria-live="polite" className="sr-only">
              {copyState === "copied"
                ? "Client review link copied."
                : copyState === "failed"
                  ? "Couldn't copy automatically. The link is selected; press Ctrl+C to copy it."
                  : ""}
            </span>
          </div>
        )}
      </section>

      {/* SRS & Document Export */}
      <section className="rounded-2xl border border-rule bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-[17px] font-semibold text-ink">
              <FileText className="h-4 w-4 text-action" />
              Export the brief
            </h2>
            <p className="text-[14px] text-graphite">
              A copy for your records or a developer. Anything the client didn&apos;t say is marked as not stated, never
              made up.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as ExportScope)}
              aria-label="Export document scope"
              className="rounded-lg border border-rule-strong bg-surface px-2.5 py-1.5 text-[14px]"
            >
              <option value="complete_srs">Full specification (15 sections)</option>
              <option value="complete_brief">Project brief (11 sections)</option>
              <option value="requirements_only">Requirements only</option>
              <option value="clarification_questions">
                Clarification questions
              </option>
              <option value="checklist">Checklist</option>
              <option value="project_summary">Project summary</option>
            </select>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as ExportFormat)}
              aria-label="Export file format"
              className="rounded-lg border border-rule-strong bg-surface px-2.5 py-1.5 text-[14px]"
            >
              <option value="markdown">Markdown (.md)</option>
              <option value="docx">Word (.docx)</option>
              <option value="pdf">PDF (print layout)</option>
              <option value="txt">Plain text (.txt)</option>
            </select>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-action px-3.5 py-1.5 text-[14px] font-semibold text-action-ink hover:bg-action-hover"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
          </div>
        </div>

        {exportMessage && (
          <p role="alert" className="mt-3 text-[14px] font-medium text-missing">
            {exportMessage}
          </p>
        )}

        <pre className="mt-4 max-h-64 overflow-auto rounded-xl border border-rule bg-sunk p-4 font-mono text-[14px] text-ink">
          {preview.markdown}
        </pre>
      </section>

      {/* Development Prep: User Stories, Test Cases & Traceability */}
      <section className="rounded-2xl border border-rule bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-[17px] font-semibold text-ink">
              <FlaskConical className="h-4 w-4 text-action" />
              User stories and test cases
            </h2>
            <p className="text-[14px] text-graphite">
              Turn the requirements into user stories and test cases your developers can work from.
            </p>
          </div>
          <button
            type="button"
            disabled={generatingDevPrep || !project.analysis}
            onClick={handleGenerateDevPrep}
            className="inline-flex items-center gap-1.5 rounded-lg bg-action px-3.5 py-1.5 text-[14px] font-semibold text-action-ink hover:bg-action-hover disabled:opacity-40"
          >
            {generatingDevPrep ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : null}
            {project.userStories.length > 0 ? "Make them again" : "Make stories and test cases"}
          </button>
        </div>

        {statusMessage && (
          <p className="mt-3 text-[14px] font-medium text-action">
            {statusMessage}
          </p>
        )}

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-[14px] font-semibold text-graphite">
              User stories ({project.userStories.length})
            </h3>
            {project.userStories.length === 0 ? (
              <p className="text-[14px] text-graphite">
                None yet.
              </p>
            ) : (
              project.userStories.map((story) => (
                <div
                  key={story.id}
                  className="rounded-xl border border-rule p-3 text-[14px]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-action">
                      {story.id} → {story.relatedRequirementId}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDevPrep(
                          project.userStories.map((s) =>
                            s.id === story.id
                              ? { ...s, verified: !s.verified }
                              : s
                          ),
                          project.testCases
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[13px] font-semibold ${
                        story.verified
                          ? "bg-confirmed-wash text-confirmed"
                          : "bg-unclear-wash text-unclear"
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {story.verified ? "Verified" : "AI Generated"}
                    </button>
                  </div>
                  <p className="mt-1 font-medium text-ink">
                    {story.formattedStory}
                  </p>
                  <ul className="mt-1.5 list-disc pl-4 text-[13px] text-graphite">
                    {story.acceptanceCriteria.map((ac, i) => (
                      <li key={i}>{ac}</li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-[14px] font-semibold text-graphite">
              Test cases ({project.testCases.length})
            </h3>
            {project.testCases.length === 0 ? (
              <p className="text-[14px] text-graphite">
                None yet.
              </p>
            ) : (
              project.testCases.map((tc) => (
                <div
                  key={tc.id}
                  className="rounded-xl border border-rule p-3 text-[14px]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-action">
                      {tc.id} → {tc.relatedRequirementId} ({tc.priority})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDevPrep(
                          project.userStories,
                          project.testCases.map((item) =>
                            item.id === tc.id
                              ? { ...item, verified: !item.verified }
                              : item
                          )
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[13px] font-semibold ${
                        tc.verified
                          ? "bg-confirmed-wash text-confirmed"
                          : "bg-unclear-wash text-unclear"
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {tc.verified ? "Verified" : "AI Generated"}
                    </button>
                  </div>
                  <p className="mt-1 font-medium text-ink">
                    {tc.scenario}
                  </p>
                  <p className="mt-1 text-[13px] text-graphite">
                    <strong>Expected:</strong> {tc.expectedResult}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
