"use client";

import { MAX_REQUEST_LENGTH } from "@/lib/schemas/analysis";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  CircleCheck,
  ClipboardCheck,
  Clock,
  Command,
  FileText,
  HelpCircle,
  History,
  LayoutGrid,
  Bot,
  GraduationCap,
  CircleHelp,
  ListChecks,
  Lock,
  Plus,
  Search,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { Wordmark } from "@/components/landing/Wordmark";
import { ThemeSwitcher } from "@/components/theme/ThemeProvider";
import { AnalysisResult } from "@/types/analysis";
import {
  AdvancedChecklistTask,
  ProposedRequirementUpdate,
  QuestionStateRecord,
  SaveState,
  TestCaseItem,
  UserStoryItem,
  WorkspaceProject,
} from "@/types/project";
import { SAMPLE_BAKERY_REQUEST } from "@/lib/sample-request";
import { withEvidenceOffsets } from "@/lib/analysis/evidence-spans";
import {
  STAGES,
  STAGE_LABELS,
  buildWorkspaceSearch,
  getNextStep,
  getStageInfo,
  parseWorkspaceSearch,
  toStage,
  type NextStep,
  type Stage,
  type StageInfo,
  type StageState,
} from "@/lib/workspace/stages";
import { dedupeQuestions, enrichAnalysis } from "@/lib/analysis/enrich";
import {
  createEmptyProject,
  createSnapshot,
  duplicateProjectRecord,
  hydrateProjectFromAnalysis,
  loadProjectsFromStorage,
  saveProjectsToStorage,
} from "@/lib/projects/store";
import {
  addQuestionFromNeed,
  addRequirement,
  answerQuestion,
  deleteRequirement,
  recordDecision,
  updateRequirement,
  applyProposedUpdate,
} from "@/lib/projects/workspace-actions";
import {
  acceptClientAnswer,
  clientAttentionCount,
  keepOwnAnswer,
  markAllChangesHandled,
  markChangeHandled,
  mergeClientReview,
} from "@/lib/projects/client-review";
import type { SharedReviewPayload } from "@/lib/share/store";
import { useAccount } from "@/lib/account/useAccount";
import { useProjectSync } from "@/lib/projects/useProjectSync";
import { AccountMenu } from "@/components/account/AccountMenu";
import { SignOutDialog } from "@/components/account/SignOutDialog";
import { SaveIndicator } from "@/components/account/SaveIndicator";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { RequestInput } from "@/components/request-input/RequestInput";
import { ProjectBriefTab } from "@/components/project-brief-editor/ProjectBriefTab";
import { EmailComposerTab } from "@/components/email-composer/EmailComposerTab";
import { CommandPalette, CommandItem } from "@/components/workspace/CommandPalette";
import { ProjectSwitcher } from "@/components/workspace/ProjectSwitcher";
import { ProjectIndex } from "@/components/workspace/ProjectIndex";
import { NextStepBar } from "@/components/workspace/NextStepBar";
import { SubTabs } from "@/components/workspace/SubTabs";
import { ShareTimeline } from "@/components/workspace/ShareTimeline";
import { projectDisplayName } from "@/lib/projects/display-name";
import { AgentPanel } from "@/components/agent/AgentPanel";
import { AgentSettings } from "@/components/agent/AgentSettings";
import { AgentCallout } from "@/components/agent/AgentCallout";
import { WorkspaceTour, buildTourSteps, tourDone } from "@/components/workspace/WorkspaceTour";
import { SectionTour, availableSteps, sectionTourSeen, setSectionToursOff, type SpotStep } from "@/components/workspace/SectionTour";
import { SECTION_TOURS, type SectionTourKey } from "@/components/workspace/section-tours";
import { AgentStatusChip } from "@/components/agent/AgentStatusChip";
import { useAgent } from "@/components/agent/useAgent";
import { EvidencePanel } from "@/components/evidence-panel/EvidencePanel";
import { AdvancedChecklistPanel } from "@/components/deliverables-checklist/AdvancedChecklistPanel";
import { ChangeHistoryTab } from "@/components/history/ChangeHistoryTab";
import { ExportShareTab } from "@/components/export-share/ExportShareTab";
import { ProjectSummary } from "@/components/workspace/ProjectSummary";
import { ProposalPanel } from "@/components/proposal/ProposalPanel";
import { RequirementsReview, type RequirementFilter } from "@/components/workspace/RequirementsReview";
import { ClientQuestions } from "@/components/workspace/ClientQuestions";
import { HistoryDrawer } from "@/components/workspace/HistoryDrawer";
import { FloatingAssistant, type AssistantAction } from "@/components/workspace/FloatingAssistant";
import {
  ClientChangeAlert,
  ClientReviewPanel,
  type ClientAlertData,
} from "@/components/workspace/ClientReviewPanel";
import { SectionIntro, scrollBehavior } from "@/components/workspace/parts";
import { StagePager } from "@/components/workspace/StagePager";

/** Projects analyzed before the richer analysis get next steps, key facts and links derived on load. */
function upgradeProject(p: WorkspaceProject): WorkspaceProject {
  if (!p.analysis) return p;
  // Older projects get the full enrichment; newer ones only lose duplicate questions.
  const analysis = p.analysis.nextActions ? dedupeQuestions(p.analysis) : enrichAnalysis(p.analysis);
  // Projects saved before quotes carried their position get it now, so the source panel marks the right spot.
  const needsOffsets = analysis.requirements.some((r) => r.evidence && r.evidenceStart === undefined);
  return {
    ...p,
    analysis: needsOffsets
      ? { ...analysis, requirements: withEvidenceOffsets(analysis.originalRequest, analysis.requirements) }
      : analysis,
  };
}

const isBlankProject = (p: WorkspaceProject) => !p.analysis && !p.requestText.trim();

const NAV_ICONS: Record<Stage, typeof FileText> = {
  request: FileText,
  review: ListChecks,
  questions: HelpCircle,
  brief: ClipboardCheck,
  share: Send,
};

const NAV_ORDER: Stage[] = STAGES;

type ReviewView = "overview" | "requirements";
type BriefView = "brief" | "checklist" | "proposal";
type ToastData = {
  type: "success" | "error";
  message: string;
  key: number;
  action?: { label: string; run: () => void };
};

/** Icon and words for a stage's state, so the rail never relies on colour alone. */
function StageStateIcon({ state, className }: { state: StageState; className?: string }) {
  if (state === "locked") return <Lock className={cn("h-3.5 w-3.5 text-graphite", className)} aria-hidden="true" />;
  if (state === "done") return <CircleCheck className={cn("h-4 w-4 text-confirmed", className)} aria-hidden="true" />;
  if (state === "waiting") return <Clock className={cn("h-4 w-4 text-graphite", className)} aria-hidden="true" />;
  return null;
}

const STATE_WORDS: Record<StageState, string> = {
  locked: "locked until you analyze a request",
  todo: "",
  needs_you: "needs you",
  waiting: "waiting for the client",
  done: "done",
};

/** The short line under each stage in the stepper: what's waiting there, in plain words. */
function stageStatusLine(stage: Stage, info: StageInfo): string {
  if (info.state === "locked") return "Analyze a request first";
  if (info.count > 0) return `${info.count} ${info.countLabel}`;
  if (info.state === "waiting") return "Waiting for the client";
  if (info.state === "needs_you") return stage === "request" ? "Paste the client's message" : "Needs you";
  if (info.state === "done") {
    if (stage === "request") return "Analyzed";
    if (stage === "review") return "All requirements confirmed";
    if (stage === "questions") return "All answered";
    if (stage === "share") return "Client approved";
    return "Approved";
  }
  if (stage === "questions") return "No questions yet";
  if (stage === "brief") return "Ready to check";
  if (stage === "share") return "Not shared yet";
  return "";
}

export default function WorkspacePage() {
  const [projects, setProjects] = useState<WorkspaceProject[]>(() => [createEmptyProject()]);
  const [activeProjectId, setActiveProjectId] = useState<string>("initial-workspace-project");
  const [hydrated, setHydrated] = useState(false);

  const [section, setSection] = useState<Stage>("request");
  const [view, setView] = useState<"stage" | "projects" | "agent">("stage");
  const [showTour, setShowTour] = useState(false);
  const [spotTour, setSpotTour] = useState<{ key: SectionTourKey; steps: SpotStep[] } | null>(null);
  const [reviewView, setReviewView] = useState<ReviewView>("overview");
  const [briefView, setBriefView] = useState<BriefView>("brief");
  const [activeReqId, setActiveReqId] = useState<string | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  // A project or stage named in the URL that may only arrive with the account sync.
  const pendingLocationRef = useRef<{ projectId?: string; stage?: Stage } | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");

  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reqFilter, setReqFilter] = useState<RequirementFilter>("all");
  const [focusReqId, setFocusReqId] = useState<string | null>(null);
  const [highlightQuestionIds, setHighlightQuestionIds] = useState<string[]>([]);

  const [toast, setToast] = useState<ToastData | null>(null);

  // The client's responses on the review link: checked on load, on focus and every 45 seconds.
  const [clientAlert, setClientAlert] = useState<ClientAlertData | null>(null);
  // Kept per project: background checks of other shared projects must not show their errors here.
  const [reviewChecks, setReviewChecks] = useState<Record<string, { checking: boolean; error: string | null }>>({});
  const setReviewCheck = useCallback(
    (projectId: string, value: { checking: boolean; error: string | null }) =>
      setReviewChecks((prev) => ({ ...prev, [projectId]: value })),
    []
  );
  const [alertPermission, setAlertPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const projectsRef = useRef(projects);
  const baseTitleRef = useRef<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  // Set when the landing page hands over a message: analyze it on arrival.
  const [autoAnalyze, setAutoAnalyze] = useState(false);
  // Holds the handed-over message so a re-run of the mount effect (StrictMode) still sees it.
  const prefillRef = useRef<string | null>(null);

  useEffect(() => {
    queueMicrotask(() => {
      if (prefillRef.current === null) {
        prefillRef.current = "";
        try {
          prefillRef.current = window.sessionStorage.getItem("briefready_prefill_request") ?? "";
          if (prefillRef.current) window.sessionStorage.removeItem("briefready_prefill_request");
        } catch {
          // Storage can be blocked; the workspace still works.
        }
      }
      const prefill = prefillRef.current;

      const loaded = loadProjectsFromStorage();
      // Empty drafts left behind by "New project" are dropped, except the one that is open.
      const loadedProjects = loaded.projects
        .filter((p) => !isBlankProject(p) || p.id === loaded.activeProjectId)
        .map(upgradeProject);
      const location = parseWorkspaceSearch(window.location.search);
      if (location.view === "projects" && !prefill) setView("projects");
      if (location.projectId || location.stage) pendingLocationRef.current = { projectId: location.projectId, stage: location.stage };
      if (prefill) {
        const fresh = createEmptyProject();
        fresh.requestText = prefill;
        setProjects([fresh, ...loadedProjects]);
        setActiveProjectId(fresh.id);
        setSection("request");
        setAutoAnalyze(true);
      } else if (loadedProjects.length > 0) {
        setProjects(loadedProjects);
        const id = loaded.activeProjectId ?? loadedProjects[0].id;
        setActiveProjectId(id);
        const first = loadedProjects.find((p) => p.id === id) ?? loadedProjects[0];
        if (first?.analysis) setSection("review");
      } else {
        const fresh = createEmptyProject();
        setProjects([fresh]);
        setActiveProjectId(fresh.id);
      }
      if ("Notification" in window) setAlertPermission(Notification.permission);
      setHydrated(true);
    });
  }, []);

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  useEffect(() => {
    if (!hydrated) return;
    const id = activeProjectId || projects[0]?.id;
    if (!id) return;
    const timer = setTimeout(() => {
      const ok = saveProjectsToStorage(projects, id);
      setSaveState(ok ? "saved" : "failed");
    }, 300);
    return () => clearTimeout(timer);
  }, [projects, activeProjectId, hydrated]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCommandPalette((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );
  const analysis = activeProject.analysis;
  const hasAnalysis = analysis !== null;

  const updateActiveProject = (updater: (prev: WorkspaceProject) => WorkspaceProject) => {
    setSaveState("unsaved");
    setProjects((prevList) =>
      prevList.map((p) =>
        p.id === activeProject.id
          ? { ...updater(p), updatedAt: new Date().toISOString(), lastAccessedAt: new Date().toISOString() }
          : p
      )
    );
  };

  const showFeedback = useCallback(
    (type: "success" | "error", message: string, action?: ToastData["action"]) => {
      const key = Date.now();
      setToast({ type, message, key, action });
      // Toasts with an Undo stay longer so there is time to reach the button.
      setTimeout(() => setToast((prev) => (prev?.key === key ? null : prev)), action ? 8000 : 3500);
    },
    []
  );

  // Optional account: when signed in, projects also sync to the account in the background.
  const account = useAccount();
  const userId = account.status === "signed_in" ? account.user.id : null;

  // First visit on this device: offer the tour once. Skipping or finishing it is remembered.
  useEffect(() => {
    if (!hydrated || tourDone()) return;
    const t = setTimeout(() => setShowTour(true), 600);
    return () => clearTimeout(t);
  }, [hydrated]);

  // Which page-level tour fits what's on screen: one per stage, sub-tab, the agent and projects.
  const sectionTourKey: SectionTourKey | null =
    view === "projects"
      ? "projects"
      : view === "agent"
        ? userId
          ? "agent"
          : null
        : section === "request"
          ? "request"
          : !analysis
            ? null
            : section === "review"
              ? reviewView === "overview"
                ? "review-overview"
                : "review-requirements"
              : section === "brief"
                ? (`brief-${briefView}` as SectionTourKey)
                : section;

  const startSectionTour = useCallback((key: SectionTourKey) => {
    const steps = availableSteps(SECTION_TOURS[key]);
    if (steps.length > 0) setSpotTour({ key, steps });
  }, []);

  // The first time someone opens a section, walk them through it (after the welcome tour).
  useEffect(() => {
    if (!hydrated || showTour || spotTour || !sectionTourKey || isLoading) return;
    if (!tourDone() || sectionTourSeen(sectionTourKey)) return;
    const t = setTimeout(() => startSectionTour(sectionTourKey), 900);
    return () => clearTimeout(t);
  }, [hydrated, showTour, spotTour, sectionTourKey, isLoading, startSectionTour]);

  const tourButton = sectionTourKey ? (
    <button
      type="button"
      onClick={() => startSectionTour(sectionTourKey)}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-rule px-3 text-[13px] font-semibold text-graphite hover:bg-sunk hover:text-ink"
    >
      <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
      Tour this page
    </button>
  ) : null;
  const sync = useProjectSync({ userId, hydrated, projects, setProjects, onNotice: showFeedback });

  // The clarification agent works on projects saved to the account. When it changes a project
  // (applies the client's answers, publishes a link), a sync brings the change into this browser.
  const agent = useAgent(userId ? activeProject.id : null, {
    enabled: Boolean(userId) && hydrated,
    onProjectChanged: () => void sync.syncNow(),
  });
  const agentRefreshRef = useRef(agent.refresh);
  const syncNowRef = useRef(sync.syncNow);
  const activeProjectRef = useRef(activeProject.id);
  useEffect(() => {
    agentRefreshRef.current = agent.refresh;
    syncNowRef.current = sync.syncNow;
    activeProjectRef.current = activeProject.id;
  }, [agent.refresh, sync.syncNow, activeProject.id]);

  // Projects the agent is watching. Their review link is checked on the server, so this browser
  // leaves it alone: merging the same answers in both places would make a sync conflict.
  const agentWatchingRef = useRef<Promise<Set<string>>>(Promise.resolve(new Set()));
  useEffect(() => {
    if (!hydrated || !userId) {
      agentWatchingRef.current = Promise.resolve(new Set());
      return;
    }
    agentWatchingRef.current = fetch("/api/agent/runs?open=1", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { projectIds: [] }))
      .then((json: { projectIds?: string[] }) => new Set(json.projectIds ?? []))
      .catch(() => new Set<string>());
  }, [hydrated, userId]);
  const agentProjectId = agent.snapshot ? activeProject.id : null;
  const agentWatching = agent.watching;
  useEffect(() => {
    if (!agentProjectId) return;
    agentWatchingRef.current = agentWatchingRef.current.then((ids) => {
      const next = new Set(ids);
      if (agentWatching) next.add(agentProjectId);
      else next.delete(agentProjectId);
      return next;
    });
  }, [agentProjectId, agentWatching]);

  // Right after signing in, open the most recently edited project instead of a blank one.
  // Synced projects arrive a moment later, so keep watching until one with content shows up.
  const openRecentRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    if (openRecentRef.current === null) {
      try {
        openRecentRef.current = window.sessionStorage.getItem("briefready_open_recent") === "1";
        window.sessionStorage.removeItem("briefready_open_recent");
      } catch {
        openRecentRef.current = false;
      }
      if (openRecentRef.current) setTimeout(() => (openRecentRef.current = false), 15_000);
    }
    if (!openRecentRef.current) return;
    const isBlank = (p: WorkspaceProject) => !p.analysis && !p.requestText.trim();
    const current = projects.find((p) => p.id === activeProjectId);
    if (current && !isBlank(current)) {
      openRecentRef.current = false;
      return;
    }
    const recent = projects
      .filter((p) => !isBlank(p))
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))[0];
    if (recent) {
      openRecentRef.current = false;
      queueMicrotask(() => {
        setActiveProjectId(recent.id);
        setSection(recent.analysis ? "review" : "request");
      });
    }
  }, [hydrated, projects, activeProjectId]);
  // A project named in the URL: open it as soon as it is here (it may arrive with the account sync).
  useEffect(() => {
    const pending = pendingLocationRef.current;
    if (!hydrated || !pending) return;
    const target = pending.projectId ? projects.find((p) => p.id === pending.projectId) : activeProject;
    if (!target) return;
    pendingLocationRef.current = null;
    openRecentRef.current = false;
    queueMicrotask(() => {
      setActiveProjectId(target.id);
      const stage = pending.stage ?? (target.analysis ? "review" : "request");
      setSection(stage !== "request" && !target.analysis ? "request" : stage);
      setView("stage");
    });
  }, [hydrated, projects, activeProject]);

  // Keep the address bar in step, so a stage can be bookmarked or reloaded.
  useEffect(() => {
    if (!hydrated || pendingLocationRef.current) return;
    const search =
      view === "projects"
        ? buildWorkspaceSearch({ view: "projects" })
        : buildWorkspaceSearch({ projectId: isBlankProject(activeProject) ? undefined : activeProject.id, stage: section });
    if (window.location.search !== search) {
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${search}`);
    }
  }, [hydrated, view, section, activeProject]);

  const [signingOut, setSigningOut] = useState(false);
  const [nudgeDismissed, setNudgeDismissed] = useState(true);
  useEffect(() => {
    queueMicrotask(() => {
      try {
        setNudgeDismissed(window.localStorage.getItem("briefready_account_nudge_dismissed") === "1");
      } catch {
        // Storage blocked: leave the nudge hidden.
      }
    });
  }, []);
  const dismissNudge = () => {
    setNudgeDismissed(true);
    try {
      window.localStorage.setItem("briefready_account_nudge_dismissed", "1");
    } catch {
      // Not remembered; it hides for this visit.
    }
  };
  const handleSignedOut = (removed: boolean) => {
    setSigningOut(false);
    sync.resetForSignOut(removed);
    if (removed) {
      const fresh = createEmptyProject();
      setProjects([fresh]);
      setActiveProjectId(fresh.id);
      setSection("request");
      showFeedback("success", "Signed out. The projects were removed from this browser.");
    } else {
      showFeedback("success", "Signed out. A copy of your projects stays in this browser.");
    }
  };

  const syncClientReview = useCallback(
    async (projectId: string, { manual = false }: { manual?: boolean } = {}) => {
      const target = projectsRef.current.find((p) => p.id === projectId);
      const token = target?.shareToken;
      if (!target || !token) return;
      if ((await agentWatchingRef.current).has(projectId)) {
        // The agent checks this link on the server. While the workspace is open, ask it to look
        // now (the server limits how often), then pull in whatever it recorded.
        if (projectId === activeProjectRef.current) await agentRefreshRef.current({ check: true });
        await syncNowRef.current();
        return;
      }
      if (manual) setReviewCheck(projectId, { checking: true, error: null });
      try {
        const res = await fetch(`/api/share/${encodeURIComponent(token)}`, { cache: "no-store" });
        if (!res.ok) {
          setReviewCheck(projectId, {
            checking: false,
            error:
              res.status === 404
                ? "The review link has expired or the server lost it. Share it again from the Share stage."
                : manual
                  ? "Couldn't check for responses. Try again."
                  : null,
          });
          return;
        }
        const payload = (await res.json()) as SharedReviewPayload;
        const latest = projectsRef.current.find((p) => p.id === projectId);
        if (!latest) return;
        setReviewCheck(projectId, { checking: false, error: null });

        const now = new Date().toISOString();
        if (latest.clientReview && latest.clientReview.clientUpdatedAt === payload.clientUpdatedAt) {
          // Nothing new from the client: only note when we last looked.
          setProjects((list) =>
            list.map((p) =>
              p.id === projectId && p.clientReview ? { ...p, clientReview: { ...p.clientReview, syncedAt: now } } : p
            )
          );
          if (manual) showFeedback("success", "No new responses from the client.");
          return;
        }

        const result = mergeClientReview(latest, payload, now);
        setProjects((list) => list.map((p) => (p.id === projectId ? mergeClientReview(p, payload, now).project : p)));

        const reviewer = payload.reviewerName?.trim() || "Your client";
        if (result.newChangeRequests.length > 0 || result.becameChangesRequested) {
          const comment = result.newComments.find((c) => c.targetType === "general")?.comment;
          setClientAlert({
            key: Date.now(),
            projectId,
            projectName: latest.name,
            reviewer,
            requests: result.newChangeRequests,
            overall: result.becameChangesRequested,
            comment,
          });
          if (document.hidden && "Notification" in window && Notification.permission === "granted") {
            const body =
              result.newChangeRequests.map((r) => (r.note ? `${r.title}: ${r.note}` : r.title)).join("\n") ||
              comment ||
              "They asked for changes to the brief.";
            const n = new Notification(`${reviewer} requested changes`, { body, tag: `briefready-${projectId}` });
            n.onclick = () => window.focus();
          }
        } else if (result.becameApproved) {
          showFeedback("success", `${reviewer} approved the brief.`);
        } else if (result.answersAdded + result.answersConflicting > 0) {
          const n = result.answersAdded + result.answersConflicting;
          showFeedback("success", `${reviewer} answered ${n} question${n === 1 ? "" : "s"}.`);
        } else if (manual) {
          showFeedback("success", "Synced the client's review.");
        }
      } catch {
        setReviewCheck(projectId, { checking: false, error: manual ? "Couldn't reach the server. Check your connection." : null });
      }
    },
    [showFeedback, setReviewCheck]
  );

  // Check every shared project once on load, so changes requested elsewhere still surface.
  useEffect(() => {
    if (!hydrated) return;
    const timers = projectsRef.current
      .filter((p) => p.shareToken)
      .map((p, i) => setTimeout(() => void syncClientReview(p.id), 400 + i * 250));
    return () => timers.forEach(clearTimeout);
  }, [hydrated, syncClientReview]);

  const activeId = activeProjectId;
  const activeToken = projects.find((p) => p.id === activeId)?.shareToken;
  useEffect(() => {
    if (!hydrated || !activeToken) return;
    const run = () => void syncClientReview(activeId);
    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };
    const timer = setInterval(run, 45_000);
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [hydrated, activeId, activeToken, syncClientReview]);

  const attentionTotal = projects.reduce((n, p) => n + clientAttentionCount(p), 0);
  useEffect(() => {
    if (baseTitleRef.current === null) baseTitleRef.current = document.title.replace(/^\(\d+\) /, "");
    document.title = attentionTotal > 0 ? `(${attentionTotal}) ${baseTitleRef.current}` : baseTitleRef.current;
  }, [attentionTotal]);

  const go = (target: Stage) => {
    if (target !== "request" && !hasAnalysis) return;
    setView("stage");
    setSection(target);
    window.scrollTo({ top: 0 });
  };

  const selectProject = (id: string) => {
    setActiveProjectId(id);
    setError(null);
    setActiveReqId(null);
    setView("stage");
    const target = projects.find((p) => p.id === id);
    setSection(target?.analysis ? "review" : "request");
    setReviewView("overview");
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, lastAccessedAt: new Date().toISOString() } : p)));
    window.scrollTo({ top: 0 });
  };

  const newProject = () => {
    // Reuse an empty draft instead of piling up "Untitled project"s.
    const blank = projects.find(isBlankProject);
    if (blank) {
      setActiveProjectId(blank.id);
    } else {
      const created = createEmptyProject();
      setProjects((prev) => [created, ...prev]);
      setActiveProjectId(created.id);
    }
    setError(null);
    setView("stage");
    setSection("request");
    window.scrollTo({ top: 0 });
    setTimeout(() => document.getElementById("project-request-input")?.focus(), 80);
  };

  const deleteProject = (id: string) => {
    const index = projects.findIndex((p) => p.id === id);
    const removed = projects[index];
    if (!removed) return;
    const remaining = projects.filter((p) => p.id !== id);
    if (remaining.length === 0) remaining.push(createEmptyProject());
    setProjects(remaining);
    if (activeProjectId === id) setActiveProjectId(remaining[0].id);
    showFeedback("success", `Deleted "${removed.name}".`, {
      label: "Undo",
      run: () =>
        setProjects((prev) => {
          if (prev.some((p) => p.id === removed.id)) return prev;
          const next = [...prev];
          next.splice(Math.min(index, next.length), 0, removed);
          return next;
        }),
    });
  };

  const openRequirements = (filter: RequirementFilter, focusId: string | null = null) => {
    setReqFilter(filter);
    setFocusReqId(focusId);
    if (focusId) setActiveReqId(focusId);
    setReviewView("requirements");
    go("review");
  };

  const openClientReview = (projectId: string = activeProject.id) => {
    setActiveProjectId(projectId);
    setView("stage");
    setSection("share");
    setTimeout(() => {
      document.getElementById("client-review")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
  };

  const enableAlerts = async () => {
    if (!("Notification" in window)) return;
    const result = await Notification.requestPermission();
    setAlertPermission(result);
    showFeedback(
      result === "granted" ? "success" : "error",
      result === "granted"
        ? "You'll get an alert here when the client asks for changes."
        : "Alerts are blocked. Allow notifications for this site in your browser settings."
    );
  };

  const activeAttention = clientAttentionCount(activeProject);
  const reviewCheck = reviewChecks[activeProject.id] ?? { checking: false, error: null };
  const latestRequestTextRef = useRef(activeProject.requestText);
  useEffect(() => {
    latestRequestTextRef.current = activeProject.requestText;
  }, [activeProject.requestText]);

  const openQuestions = (ids: string[]) => {
    setHighlightQuestionIds(ids);
    go("questions");
  };

  const cancelAnalyze = () => {
    abortControllerRef.current?.abort();
    setIsLoading(false);
    showFeedback("success", "Analysis stopped. Your text is still here.");
  };

  const handleAnalyze = async () => {
    if (isLoading) return;
    const textToAnalyze = activeProject.requestText.trim();
    if (!textToAnalyze) {
      setError("Describe the project on the Request page before analyzing.");
      setSection("request");
      return;
    }

    setError(null);
    setIsLoading(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestText: textToAnalyze }),
        signal: controller.signal,
      });

      const data = await response.json();
      if (!response.ok) {
        const errMsg =
          typeof data?.error === "string"
            ? data.error
            : (data?.error?.message ?? "The analysis didn't finish. Please try again.");
        setError(errMsg);
        return;
      }

      const result = data as AnalysisResult;
      // A new analysis has new question and step ids, so earlier answers no longer line up.
      updateActiveProject((proj) => ({
        ...hydrateProjectFromAnalysis(
          { ...proj, questionStates: {}, doneActionIds: [], handledNeedIds: [] },
          result,
          "Analysis Engine"
        ),
        // Rename projects still carrying an automatic name; keep names the user chose.
        name:
          /^untitled project$/i.test(proj.name) || (proj.analysis && proj.name === proj.analysis.projectTitle)
            ? result.projectTitle
            : proj.name,
      }));
      setReqFilter("all");
      setFocusReqId(null);
      setHighlightQuestionIds([]);
      setActiveReqId(null);
      setReviewView("overview");
      setSection("review");
      window.scrollTo({ top: 0 });
      showFeedback(
        "success",
        result.analysisMode === "fallback"
          ? `Analyzed "${result.projectTitle}" with the rule-based analyzer.`
          : `Analyzed "${result.projectTitle}".`
      );
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setError("Couldn't reach the analysis service. Check your connection and try again.");
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  useEffect(() => {
    if (!hydrated || !autoAnalyze || !activeProject.requestText.trim()) return;
    queueMicrotask(() => {
      setAutoAnalyze(false);
      if (activeProject.requestText.length > MAX_REQUEST_LENGTH) {
        // Keep the whole message so nothing is silently dropped; ask for a trim instead.
        showFeedback("error", `This message is over the ${MAX_REQUEST_LENGTH.toLocaleString()}-character limit. Trim it, then analyze.`);
        return;
      }
      void handleAnalyze();
    });
    // handleAnalyze reads the latest project state; it only needs to run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, autoAnalyze, activeProject.requestText]);

  const handleApproveProposal = (proposal: ProposedRequirementUpdate) => {
    updateActiveProject((proj) =>
      applyProposedUpdate(proj, proposal, { source: "clarification_sync", actor: "Project Owner" })
    );
    showFeedback(
      "success",
      proposal.targetRequirementId ? `Updated "${proposal.targetTitle}".` : "Added the answer to the brief."
    );
  };

  const applyAssistantAction = async (action: AssistantAction): Promise<string> => {
    switch (action.type) {
      case "answer_question":
        updateActiveProject((p) => answerQuestion(p, action.questionId, action.answer, "ai_assistant"));
        showFeedback("success", "Answer saved.");
        return "Answer saved";
      case "record_decision":
        updateActiveProject((p) => recordDecision(p, action.text, "ai_assistant"));
        showFeedback("success", "Decision added to the brief.");
        return "Decision recorded";
      case "add_requirement":
        updateActiveProject((p) =>
          addRequirement(p, { title: action.title, description: action.description }, "ai_assistant")
        );
        showFeedback("success", `Added "${action.title}" as unclear.`);
        return "Requirement added";
      case "update_requirement": {
        const existing = analysis?.requirements.find((r) => r.id === action.requirementId);
        if (!existing) {
          showFeedback("error", "That requirement no longer exists.");
          return "Requirement not found";
        }
        updateActiveProject((p) =>
          updateRequirement(
            p,
            action.requirementId,
            { description: action.description, ...(action.title ? { title: action.title } : {}) },
            "ai_assistant"
          )
        );
        showFeedback("success", `Rewrote "${existing.title}".`);
        return "Requirement updated";
      }
      case "open_section": {
        const target = toStage(action.section) ?? "review";
        if (action.section === "requirements") setReviewView("requirements");
        if (action.section === "summary") setReviewView("overview");
        go(target);
        return `Opened ${STAGE_LABELS[target]}`;
      }
      case "start_project": {
        const fresh: WorkspaceProject = {
          ...createEmptyProject(),
          name: action.name.trim() || "New Project",
          requestText: action.requestText.trim(),
        };
        setProjects((list) => [fresh, ...list]);
        setActiveProjectId(fresh.id);
        go("request");
        showFeedback("success", `Started project "${fresh.name}".`);
        return `Started project "${fresh.name}"`;
      }
      case "set_request": {
        const incoming = action.text.trim();
        const prev = latestRequestTextRef.current.trim();
        const isSample = prev === SAMPLE_BAKERY_REQUEST.trim();
        const replace = action.mode !== "append" || !prev || isSample;
        // Replacing an analyzed project or a draft the user wrote would lose work, so that starts a new project.
        if (replace && (activeProject.analysis || (prev && !isSample))) {
          const fresh: WorkspaceProject = { ...createEmptyProject(), requestText: incoming };
          latestRequestTextRef.current = incoming;
          // Carry the conversation over so the assistant panel keeps it after switching projects.
          const fromId = activeProject.id;
          setProjects((list) => [
            { ...fresh, voiceHistory: list.find((p) => p.id === fromId)?.voiceHistory ?? [] },
            ...list,
          ]);
          setActiveProjectId(fresh.id);
          setError(null);
          go("request");
          showFeedback("success", "Started a new project with that request.");
          return "Started a new project";
        }
        const nextText =
          replace ? incoming : prev.toLowerCase().includes(incoming.toLowerCase()) ? prev : `${prev}
${incoming}`;
        latestRequestTextRef.current = nextText;
        updateActiveProject((p) => ({ ...p, requestText: nextText }));
        setError(null);
        go("request");
        showFeedback("success", replace ? "Request added." : "Added to the request.");
        return replace ? "Request added" : "Added to the request";
      }
      case "analyze_request": {
        if (isLoading) return "Analysis already running";
        if (!latestRequestTextRef.current.trim()) {
          setError("Describe the project on the Request page before analyzing.");
          go("request");
          return "Request is empty";
        }
        // Runs on the next render, so it sees a request or project the assistant has just set.
        setAutoAnalyze(true);
        go("request");
        return "Analysis started";
      }
    }
  };

  const closeHistory = useCallback(() => setShowHistory(false), []);

  // One rule for every badge: the items in that stage that need you.
  const stageInfo = getStageInfo(activeProject);
  const rawNext = getNextStep(activeProject);
  const nextStep: NextStep =
    rawNext.stage === "brief" && section === "brief" && rawNext.tone === "action"
      ? { ...rawNext, stage: "share", title: "Share the brief for sign-off", cta: "Go to Share" }
      : rawNext;

  const actOnNextStep = () => {
    const step = nextStep;
    if (step.stage === "request") {
      if (activeProject.requestText.trim()) void handleAnalyze();
      else {
        go("request");
        setTimeout(() => document.getElementById("project-request-input")?.focus(), 60);
      }
      return;
    }
    if (step.stage === "share" && step.tone === "waiting") {
      go("share");
      void syncClientReview(activeProject.id, { manual: true });
      return;
    }
    if (step.stage === "share" && clientAttentionCount(activeProject) > 0) {
      openClientReview();
      return;
    }
    if (step.stage === "brief") setBriefView("brief");
    go(step.stage);
    if (step.stage === "questions") {
      setTimeout(() => {
        const first = document.querySelector<HTMLElement>("[id^='question-']");
        first?.focus({ preventScroll: true });
      }, 80);
    }
  };

  const visibleProjects = projects.filter((p) => !isBlankProject(p) || p.id === activeProject.id);

  const commands: CommandItem[] = [
    { id: "cmd-projects", label: "All projects", category: "Projects", onSelect: () => setView("projects") },
    { id: "cmd-tour", label: "Getting started tour", category: "Help", onSelect: () => setShowTour(true) },
    ...(sectionTourKey
      ? [{ id: "cmd-page-tour", label: "Tour this page", category: "Help", onSelect: () => startSectionTour(sectionTourKey) }]
      : []),
    {
      id: "cmd-tips-on",
      label: "Turn page tips back on",
      category: "Help",
      onSelect: () => {
        setSectionToursOff(false);
        showFeedback("success", "Page tips are on again.");
      },
    },
    { id: "cmd-new-proj", label: "New project", category: "Projects", onSelect: newProject },
    ...visibleProjects
      .filter((p) => p.id !== activeProject.id)
      .slice(0, 8)
      .map((p) => ({
        id: `cmd-proj-${p.id}`,
        label: `Open ${p.name}`,
        category: "Projects",
        onSelect: () => selectProject(p.id),
      })),
    ...NAV_ORDER.filter((id) => id === "request" || hasAnalysis).map((id) => ({
      id: `cmd-nav-${id}`,
      label: `Go to ${STAGE_LABELS[id]}`,
      category: "Go to",
      onSelect: () => go(id),
    })),
    { id: "cmd-assistant", label: "Open the assistant", category: "Go to", onSelect: () => setAssistantOpen(true) },
    { id: "cmd-history", label: "Open history", category: "Go to", onSelect: () => setShowHistory(true) },
    ...(analysis?.requirements.map((r) => ({
      id: `cmd-req-${r.id}`,
      label: r.title,
      category: "Requirements",
      keywords: r.description,
      onSelect: () => openRequirements("all", r.id),
    })) ?? []),
  ];

  const intro: Record<Exclude<Stage, "request">, { title: string; text: string }> = {
    review: {
      title: "Review",
      text: "What the client asked for, checked against their own words. Settle what's unclear or missing before you quote.",
    },
    questions: {
      title: "Questions for the client",
      text: "Ask these, then record the answers. Each answer can update the requirement it settles.",
    },
    brief: {
      title: "Brief",
      text: "The scope you'll quote and build against, plus a checklist for the build.",
    },
    share: {
      title: "Share",
      text: "Send the client a review link to answer, approve or ask for changes. Export files for your own records.",
    },
  };

  const showNextBar = view === "stage" && hasAnalysis && !isLoading;

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <a
        href="#workspace-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-[var(--radius-control)] focus:bg-surface focus:px-3 focus:py-2 focus:text-ink focus:shadow-overlay"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-rule bg-surface/95 backdrop-blur-sm">
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
            <Link href="/" aria-label="BriefReady home" className="hidden shrink-0 rounded-[var(--radius-control)] sm:block">
              <Wordmark className="text-[19px]" />
            </Link>
            <span className="hidden text-rule-strong sm:inline" aria-hidden="true">
              /
            </span>
            <ProjectSwitcher
              projects={visibleProjects}
              active={activeProject}
              onSelect={selectProject}
              onNew={newProject}
              onShowAll={() => setView("projects")}
            />
          </div>

          <div className="flex items-center gap-0.5 sm:gap-2">
            <SaveIndicator
              saveState={saveState}
              signedIn={userId !== null}
              syncStatus={sync.status}
              localOnly={sync.localOnly.includes(activeProject.id)}
              onMoveToAccount={() => sync.moveToAccount(activeProject.id)}
              onRetry={() => void sync.syncNow()}
            />
            <button
              type="button"
              onClick={() => setShowCommandPalette(true)}
              aria-label="Search the workspace"
              aria-keyshortcuts="Control+K Meta+K"
              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 text-[14px] font-medium text-graphite hover:bg-sunk hover:text-ink md:border md:border-rule-strong"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span className="hidden md:inline">Search</span>
              <kbd className="hidden items-center gap-0.5 rounded border border-rule px-1 font-sans text-[13px] md:inline-flex">
                <Command className="h-2.5 w-2.5" aria-hidden="true" />K
              </kbd>
            </button>
            {activeProject.shareToken && hasAnalysis && (
              <button
                type="button"
                onClick={() => openClientReview()}
                aria-label={
                  activeAttention > 0
                    ? `Client review: ${activeAttention} item${activeAttention === 1 ? " needs" : "s need"} your attention`
                    : "Client review"
                }
                className={cn(
                  "relative inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 text-[14px] font-medium hover:bg-sunk",
                  activeAttention > 0 ? "text-ink" : "text-graphite hover:text-ink"
                )}
              >
                {activeAttention > 0 ? (
                  <BellRing className="h-4 w-4 text-unclear" aria-hidden="true" />
                ) : (
                  <Bell className="h-4 w-4" aria-hidden="true" />
                )}
                <span className="hidden md:inline">Client</span>
                {activeAttention > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0.5 right-0.5 min-w-[17px] rounded-full bg-unclear px-1 text-center text-[12px] leading-[17px] font-bold tabular-nums text-surface md:static md:ml-0.5"
                  >
                    {activeAttention}
                  </span>
                )}
              </button>
            )}
            {userId && agent.snapshot?.enabled && (
              <AgentStatusChip
                run={agent.snapshot.run}
                pendingApprovals={agent.snapshot.approvals.length}
                onClick={() => setView("agent")}
              />
            )}
            <button
              type="button"
              onClick={() => setShowHistory(true)}
              className="hidden h-9 items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 text-[14px] font-medium text-graphite hover:bg-sunk hover:text-ink sm:inline-flex"
              aria-label="Open history"
            >
              <History className="h-4 w-4" aria-hidden="true" />
              <span className="hidden lg:inline">History</span>
            </button>
            <ThemeSwitcher compact />
            <AccountMenu account={account} onSignOut={() => setSigningOut(true)} />
          </div>
        </div>
        {sync.importOffer && (
          <div className="flex flex-col gap-2 border-t border-rule bg-action-soft/60 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-[14px] text-ink">
              Move the {sync.importOffer.count === 1 ? "project" : `${sync.importOffer.count} projects`} in this browser to
              your account? {sync.importOffer.count === 1 ? "It" : "They"} will open on any device you sign in on.
            </p>
            <div className="flex shrink-0 gap-2">
              <Button size="sm" onClick={() => void sync.acceptImport()}>
                Move to account
              </Button>
              <Button size="sm" variant="quiet" onClick={sync.declineImport}>
                Not now
              </Button>
            </div>
          </div>
        )}
        {account.status === "guest" && hasAnalysis && !nudgeDismissed && (
          <div className="flex items-center justify-between gap-3 border-t border-rule px-4 py-2 sm:px-6">
            <p className="text-[14px] text-graphite">
              Your projects are saved in this browser only.{" "}
              <Link href="/signup?next=/workspace" className="font-semibold text-action hover:underline">
                Create a free account
              </Link>{" "}
              to keep them on every device.
            </p>
            <button
              type="button"
              onClick={dismissNudge}
              aria-label="Dismiss"
              className="shrink-0 rounded-[var(--radius-control)] p-1 text-graphite hover:bg-sunk hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </header>

      <div className="flex flex-1">
        <aside
          aria-label="Workspace"
          className="sticky top-[57px] hidden h-[calc(100vh-57px)] w-60 shrink-0 flex-col border-r border-rule bg-surface p-3 md:flex"
        >
          {userId && (
            <button
              type="button"
              onClick={() => {
                setView("agent");
                window.scrollTo({ top: 0 });
              }}
              aria-current={view === "agent" ? "page" : undefined}
              className={cn(
                "mb-4 flex w-full items-center gap-3 rounded-[var(--radius-panel)] border p-3 text-left transition-colors",
                view === "agent"
                  ? "border-action bg-action text-surface"
                  : "border-action/30 bg-action-soft text-ink hover:border-action/60"
              )}
            >
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                  view === "agent" ? "bg-surface/20" : "bg-action text-surface"
                )}
              >
                <Bot className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">AI agent</span>
                <span className={cn("block truncate text-[13px]", view === "agent" ? "text-surface/85" : "text-graphite")}>
                  {(agent.snapshot?.approvals.length ?? 0) > 0
                    ? `${agent.snapshot!.approvals.length} waiting for you`
                    : agent.snapshot?.run?.open
                      ? agent.watching
                        ? "Watching for the client"
                        : "Working"
                      : agent.snapshot?.policy.fullAutonomy
                        ? "Full autonomy"
                        : "Ready to run"}
                </span>
              </span>
              {(agent.snapshot?.approvals.length ?? 0) > 0 ? (
                <span className="min-w-[20px] rounded-full bg-unclear px-1.5 text-center text-[12px] leading-[20px] font-bold tabular-nums text-surface">
                  {agent.snapshot!.approvals.length}
                </span>
              ) : agent.watching ? (
                <span className="h-2 w-2 rounded-full bg-confirmed" aria-hidden="true" />
              ) : null}
            </button>
          )}
          <nav aria-label="Stages" className="flex-1">
            <p className="mb-3 px-3 text-[14px] font-semibold text-graphite">Project stages</p>
            <ol className="stage-steps">
              {NAV_ORDER.map((id, i) => {
                const active = view === "stage" && section === id;
                const info = stageInfo[id];
                const locked = info.state === "locked";
                const line = stageStatusLine(id, info);
                const words = [info.count > 0 ? `${info.count} ${info.countLabel}` : "", STATE_WORDS[info.state]]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <li key={id} className="stage-step" data-state={info.state} data-active={active ? "" : undefined}>
                    <button
                      type="button"
                      onClick={() => go(id)}
                      disabled={locked}
                      aria-current={active ? "step" : undefined}
                      className={cn(
                        "group relative flex w-full items-start gap-3 rounded-[var(--radius-control)] px-3 py-2 text-left transition-colors",
                        active ? "bg-sunk" : locked ? "cursor-not-allowed" : "hover:bg-sunk"
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "stage-node relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold tabular-nums transition-colors",
                          active
                            ? "border-ink bg-ink text-paper"
                            : info.state === "done"
                              ? "border-confirmed bg-confirmed-wash text-confirmed"
                              : locked
                                ? "border-rule bg-surface text-graphite/70"
                                : "border-rule-strong bg-surface text-ink"
                        )}
                      >
                        {info.state === "done" && !active ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              "text-[15px] font-medium",
                              active ? "font-semibold text-ink" : locked ? "text-graphite/80" : "text-ink"
                            )}
                          >
                            <span className="sr-only">Stage {i + 1}: </span>
                            {STAGE_LABELS[id]}
                          </span>
                          {info.count > 0 && (
                            <span
                              aria-hidden="true"
                              className={cn(
                                "rounded-full px-1.5 text-[13px] leading-5 font-semibold tabular-nums",
                                info.state === "needs_you" ? "bg-ink text-paper" : "bg-paper text-ink ring-1 ring-rule"
                              )}
                            >
                              {info.count}
                            </span>
                          )}
                          {info.count === 0 && info.state === "waiting" && <StageStateIcon state="waiting" />}
                        </span>
                        <span
                          className={cn(
                            "mt-0.5 block truncate text-[13px]",
                            info.state === "needs_you" && !active ? "text-ink/80" : "text-graphite"
                          )}
                          aria-hidden="true"
                        >
                          {line}
                        </span>
                        {words && <span className="sr-only">, {words}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          {showNextBar && (
            <NextStepBar
              variant="card"
              step={nextStep}
              currentStage={section}
              onAct={actOnNextStep}
              busy={reviewCheck.checking && nextStep.tone === "waiting"}
              className="mb-3"
            />
          )}

          <div className="space-y-1 border-t border-rule pt-3">
            <button
              type="button"
              onClick={() => setView("projects")}
              aria-current={view === "projects" ? "page" : undefined}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-[15px] font-medium",
                view === "projects" ? "bg-sunk text-ink" : "text-graphite hover:bg-sunk hover:text-ink"
              )}
            >
              <LayoutGrid className="h-4 w-4" aria-hidden="true" />
              All projects
              <span className="ml-auto text-[14px] tabular-nums">{visibleProjects.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowTour(true)}
              className="flex w-full items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-[15px] font-medium text-graphite hover:bg-sunk hover:text-ink"
            >
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
              Getting started tour
            </button>
            <button
              type="button"
              onClick={newProject}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-rule-strong bg-surface px-3 text-[14px] font-semibold text-ink hover:bg-sunk"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New project
            </button>
          </div>
        </aside>

        <main
          id="workspace-main"
          tabIndex={-1}
          className={cn(
            "min-w-0 flex-1 px-4 pt-6 outline-none sm:px-6 lg:px-10 lg:pt-8",
            showNextBar ? "pb-48 md:pb-16" : "pb-28 md:pb-16"
          )}
        >
          {view === "agent" && userId ? (
            <div key="agent" className="ws-enter mx-auto max-w-5xl space-y-6">
              <header>
                <div className="flex items-center justify-between gap-3">
                  <h1 className="text-[24px] font-semibold text-ink">AI agent</h1>
                  {tourButton}
                </div>
                <p className="mt-1 max-w-prose text-[15px] text-graphite">
                  For {projectDisplayName(activeProject)}: the agent asks the client your open questions, watches for
                  answers and suggests brief updates. You choose how much it does on its own.
                </p>
              </header>
              <AgentPanel
                agent={agent}
                canRun={!sync.localOnly.includes(activeProject.id) && Boolean(activeProject.requestText.trim())}
                cannotRunReason={
                  sync.localOnly.includes(activeProject.id)
                    ? "Move this project to your account to use the agent."
                    : "Add the client's request first."
                }
                onBeforeStart={() => sync.syncNow()}
              />
              {agent.snapshot && (
                <AgentSettings
                  key={activeProject.id}
                  policy={agent.snapshot.policy}
                  project={activeProject}
                  ownerName={account.status === "signed_in" ? account.user.name : ""}
                  busy={agent.busy === "policy"}
                  cannotSaveReason={
                    sync.localOnly.includes(activeProject.id)
                      ? "Move this project to your account to save settings."
                      : undefined
                  }
                  onSave={agent.savePolicy}
                />
              )}
            </div>
          ) : view === "projects" ? (
            <div key="projects" className="ws-enter mx-auto max-w-5xl">
              <div className="mb-2 flex justify-end">{tourButton}</div>
              <ProjectIndex
                projects={visibleProjects}
                activeId={activeProject.id}
                onOpen={selectProject}
                onNew={newProject}
                onRename={(id, name) =>
                  setProjects((prev) =>
                    prev.map((p) => (p.id === id ? { ...p, name, updatedAt: new Date().toISOString() } : p))
                  )
                }
                onDuplicate={(id) => {
                  const source = projects.find((p) => p.id === id);
                  if (!source) return;
                  const copy = duplicateProjectRecord(source);
                  setProjects((prev) => [copy, ...prev]);
                  showFeedback("success", `Made a copy of "${source.name}".`);
                }}
                onDelete={deleteProject}
              />
            </div>
          ) : (
          <div
            key={`${activeProject.id}-${section}`}
            className={cn(
              "ws-enter mx-auto",
              (section === "review" && reviewView === "requirements") || (section === "brief" && briefView === "brief")
                ? "max-w-7xl"
                : "max-w-5xl"
            )}
          >
            {/* The agent leads every stage: what it is doing, and one tap to it. */}
            {userId && agent.snapshot && (
              <div className="mb-5">
                <AgentCallout
                  run={agent.snapshot.run}
                  pendingApprovals={agent.snapshot.approvals.length}
                  enabled={agent.snapshot.enabled}
                  fullAutonomy={agent.snapshot.policy.fullAutonomy}
                  onOpen={() => {
                    setView("agent");
                    window.scrollTo({ top: 0 });
                  }}
                />
              </div>
            )}

            {section !== "request" && analysis && (
              <SectionIntro title={intro[section].title} actions={tourButton}>
                {intro[section].text}
              </SectionIntro>
            )}

            {section === "request" && (
              <div className="mx-auto max-w-3xl space-y-4">
                <div className="flex justify-end">{tourButton}</div>
                {analysis && !isLoading && (
                  <div className="flex flex-col gap-2 rounded-[var(--radius-panel)] border border-rule bg-surface px-4 py-3 text-[15px] sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-graphite">
                      This request was analyzed. Analyzing again replaces the requirements, questions and answers.
                    </p>
                    <button
                      type="button"
                      onClick={() => go("review")}
                      className="shrink-0 self-start font-semibold text-action hover:underline sm:self-auto"
                    >
                      Back to Review
                    </button>
                  </div>
                )}
                <RequestInput
                  value={activeProject.requestText}
                  onChange={(val) => updateActiveProject((p) => ({ ...p, requestText: val }))}
                  onAnalyze={handleAnalyze}
                  onCancel={cancelAnalyze}
                  firstRun={!projects.some((p) => p.analysis)}
                  onLoadSample={() => {
                    updateActiveProject((p) => ({ ...p, requestText: SAMPLE_BAKERY_REQUEST }));
                    setError(null);
                  }}
                  onClear={() => updateActiveProject((p) => ({ ...p, requestText: "" }))}
                  isLoading={isLoading}
                  error={error}
                />
                <details className="group rounded-[var(--radius-panel)] px-1 text-[15px] text-graphite">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-[var(--radius-control)] px-1 py-1 hover:text-ink">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    How your data is handled
                  </summary>
                  <p className="fade-in mt-2 max-w-[68ch] px-1 leading-relaxed">
                    Projects are saved in this browser, and in your account when you&apos;re signed in. When you analyze a
                    request or use the assistant, the text is sent over HTTPS to the configured AI provider. Without one,
                    a rule-based analyzer runs on the server and nothing goes to an AI provider. A client review link
                    stores only the shared snapshot, under a link that can&apos;t be guessed.
                  </p>
                </details>
              </div>
            )}

            {section === "review" && analysis && (
              <div className="space-y-5">
                <SubTabs
                  idPrefix="review"
                  label="Review"
                  value={reviewView}
                  onChange={setReviewView}
                  tabs={[
                    { id: "overview", label: "Overview" },
                    { id: "requirements", label: "Requirements" },
                  ]}
                />
                <div id="review-panel" role="tabpanel" aria-labelledby={`review-tab-${reviewView}`} key={reviewView} className="ws-enter">
                  {reviewView === "overview" ? (
                    <ProjectSummary
                      analysis={analysis}
                      questionStates={activeProject.questionStates}
                      doneActionIds={activeProject.doneActionIds ?? []}
                      onToggleAction={(id) =>
                        updateActiveProject((p) => {
                          const done = p.doneActionIds ?? [];
                          return {
                            ...p,
                            doneActionIds: done.includes(id) ? done.filter((x) => x !== id) : [...done, id],
                          };
                        })
                      }
                      onRecordDecision={(text, actionId) => {
                        updateActiveProject((p) => ({
                          ...recordDecision(p, text),
                          doneActionIds: [...new Set([...(p.doneActionIds ?? []), actionId])],
                        }));
                        showFeedback("success", "Decision added to the brief.");
                      }}
                      onOpenQuestions={openQuestions}
                      onOpenRequirements={(f) => openRequirements(f)}
                      onNavigate={go}
                      onRetryWithAi={() => go("request")}
                    />
                  ) : (
                    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] xl:items-start">
                      <details className="rounded-[var(--radius-panel)] border border-rule bg-surface xl:hidden">
                        <summary className="cursor-pointer px-4 py-3 text-[15px] font-semibold text-ink">
                          Show the client&apos;s message
                        </summary>
                        <EvidencePanel
                          source={analysis.originalRequest}
                          requirements={analysis.requirements}
                          activeId={activeReqId}
                          onSelectRequirement={(id) => {
                            setActiveReqId(id);
                            setReqFilter("all");
                            setFocusReqId(id);
                          }}
                          className="border-0 border-t"
                        />
                      </details>
                      <RequirementsReview
                        analysis={analysis}
                        questionStates={activeProject.questionStates}
                        filter={reqFilter}
                        onFilterChange={setReqFilter}
                        focusId={focusReqId}
                        handledNeedIds={activeProject.handledNeedIds ?? []}
                        clientDecisions={activeProject.clientReview?.decisions ?? {}}
                        onActiveChange={setActiveReqId}
                        onMarkChangeHandled={(id) => {
                          updateActiveProject((p) => markChangeHandled(p, id));
                          showFeedback("success", "Marked handled.");
                        }}
                        onUpdate={(id, patch) => {
                          updateActiveProject((p) => updateRequirement(p, id, patch));
                          showFeedback("success", patch.status ? `Marked ${patch.status}.` : "Requirement updated.");
                        }}
                        onDelete={(id) => {
                          const before = activeProject;
                          const title = analysis.requirements.find((r) => r.id === id)?.title ?? "requirement";
                          updateActiveProject((p) => deleteRequirement(p, id));
                          showFeedback("success", `Removed "${title}".`, {
                            label: "Undo",
                            run: () =>
                              setProjects((list) =>
                                list.map((p) =>
                                  p.id === before.id
                                    ? {
                                        ...p,
                                        analysis: before.analysis,
                                        editableBrief: before.editableBrief,
                                        changeHistory: before.changeHistory,
                                        checklistTasks: before.checklistTasks,
                                      }
                                    : p
                                )
                              ),
                          });
                        }}
                        onAdd={(input) => {
                          updateActiveProject((p) => addRequirement(p, input));
                          showFeedback("success", `Added "${input.title.trim()}".`);
                        }}
                        onAskAboutNeed={(need) => {
                          updateActiveProject((p) => ({
                            ...addQuestionFromNeed(p, need),
                            handledNeedIds: [...(p.handledNeedIds ?? []), need.id],
                          }));
                          showFeedback("success", "Added to your questions.");
                        }}
                        onAddNeed={(need) => {
                          updateActiveProject((p) => ({
                            ...addRequirement(p, {
                              title: need.title,
                              description: need.why,
                              reason: "Suggested by BriefReady. The client hasn't asked for it yet.",
                            }),
                            handledNeedIds: [...(p.handledNeedIds ?? []), need.id],
                          }));
                          showFeedback("success", `Added "${need.title}" as unclear.`);
                        }}
                        onOpenQuestions={openQuestions}
                      />
                      <EvidencePanel
                        source={analysis.originalRequest}
                        requirements={analysis.requirements}
                        activeId={activeReqId}
                        onSelectRequirement={(id) => {
                          setActiveReqId(id);
                          setReqFilter("all");
                          setFocusReqId(id);
                        }}
                        className="hidden xl:flex"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {section === "questions" && analysis && (
              <ClientQuestions
                questions={analysis.clarificationQuestions}
                requirements={analysis.requirements}
                questionStates={activeProject.questionStates}
                highlightIds={highlightQuestionIds}
                emailComposer={
                  <EmailComposerTab
                    analysis={analysis}
                    brief={activeProject.editableBrief ?? analysis.brief}
                    onFeedback={showFeedback}
                  />
                }
                onAnswer={(qId, answer) => {
                  updateActiveProject((p) => answerQuestion(p, qId, answer));
                  showFeedback("success", "Answer saved.");
                }}
                onSetStatus={(qId, status) =>
                  updateActiveProject((p) => {
                    const prev: QuestionStateRecord = p.questionStates[qId] ?? {
                      questionId: qId,
                      status: "open",
                      answer: "",
                    };
                    return {
                      ...p,
                      questionStates: { ...p.questionStates, [qId]: { ...prev, status } },
                    };
                  })
                }
                onApproveProposal={handleApproveProposal}
                onUseClientAnswer={(qId) => {
                  updateActiveProject((p) => acceptClientAnswer(p, qId));
                  showFeedback("success", "Using the client's answer.");
                }}
                onKeepOwnAnswer={(qId) => updateActiveProject((p) => keepOwnAnswer(p, qId))}
                onRejectProposal={(qId) =>
                  updateActiveProject((p) => {
                    const qState = p.questionStates[qId];
                    if (!qState?.proposedUpdate) return p;
                    return {
                      ...p,
                      questionStates: {
                        ...p.questionStates,
                        [qId]: { ...qState, proposedUpdate: { ...qState.proposedUpdate, status: "rejected" } },
                      },
                    };
                  })
                }
                onOpenRequirement={(id) => openRequirements("all", id)}
                onFeedback={showFeedback}
              />
            )}

            {section === "brief" && analysis && (
              <div className="space-y-5">
                <SubTabs
                  idPrefix="brief"
                  label="Brief"
                  value={briefView}
                  onChange={setBriefView}
                  tabs={[
                    { id: "brief", label: "Project brief" },
                    { id: "checklist", label: "Build checklist" },
                    { id: "proposal", label: "Proposal" },
                  ]}
                />
                <div id="brief-panel" role="tabpanel" aria-labelledby={`brief-tab-${briefView}`} key={briefView} className="ws-enter">
                  {briefView === "proposal" ? (
                    <ProposalPanel
                      project={activeProject}
                      onChange={(nextProposal) => updateActiveProject((p) => ({ ...p, proposal: nextProposal }))}
                      onFeedback={showFeedback}
                    />
                  ) : briefView === "brief" ? (
                    activeProject.editableBrief ? (
                      <ProjectBriefTab
                        brief={activeProject.editableBrief}
                        analysisMode={analysis.analysisMode}
                        onChange={(nextBrief) =>
                          updateActiveProject((p) => {
                            // The brief's title is the project's name everywhere: project list, exports,
                            // file names and the client review page.
                            const nextTitle = nextBrief.projectTitle.value.trim();
                            const titleChanged = nextTitle && nextTitle !== p.editableBrief?.projectTitle.value.trim();
                            return { ...p, editableBrief: nextBrief, ...(titleChanged ? { name: nextTitle.slice(0, 200) } : {}) };
                          })
                        }
                        onFeedback={showFeedback}
                      />
                    ) : (
                      <p className="text-[15px] text-graphite">Analyze the request to create a brief.</p>
                    )
                  ) : (
                    <AdvancedChecklistPanel
                      tasks={activeProject.checklistTasks}
                      requirements={analysis.requirements}
                      onChangeTasks={(nextTasks: AdvancedChecklistTask[]) =>
                        updateActiveProject((p) => ({ ...p, checklistTasks: nextTasks }))
                      }
                    />
                  )}
                </div>
              </div>
            )}

            {section === "share" && analysis && (
              <div className="space-y-6">
                <ShareTimeline project={activeProject} />
                {activeProject.shareToken && (
                  <ClientReviewPanel
                    project={activeProject}
                    checking={reviewCheck.checking}
                    error={reviewCheck.error}
                    canAlert={alertPermission === "default"}
                    onCheck={() => void syncClientReview(activeProject.id, { manual: true })}
                    onOpenQuestions={openQuestions}
                    onEnableAlerts={() => void enableAlerts()}
                    onOpenRequirement={(id) => openRequirements("all", id)}
                    onMarkHandled={(id) => {
                      updateActiveProject((p) => markChangeHandled(p, id));
                      showFeedback("success", "Marked handled.");
                    }}
                    onMarkAllHandled={() => {
                      updateActiveProject(markAllChangesHandled);
                      setClientAlert(null);
                      showFeedback("success", "All client changes marked handled.");
                    }}
                  />
                )}
                <ExportShareTab
                  project={activeProject}
                  onUpdateDevPrep={(userStories: UserStoryItem[], testCases: TestCaseItem[]) =>
                    updateActiveProject((p) => ({ ...p, userStories, testCases }))
                  }
                  onUpdateShareToken={(token, ownerKey) =>
                    updateActiveProject((p) => ({
                      ...p,
                      shareToken: token,
                      shareOwnerKey: ownerKey ?? p.shareOwnerKey,
                      // A new share starts a new round of review.
                      status: p.status === "draft" || p.status === "changes_requested" ? "awaiting_review" : p.status,
                      clientReview: p.clientReview ? { ...p.clientReview, overallChangesHandled: true } : p.clientReview,
                    }))
                  }
                  onRevokeShare={() =>
                    updateActiveProject((p) => ({ ...p, shareToken: undefined, shareOwnerKey: undefined }))
                  }
                />
              </div>
            )}

            {hasAnalysis && !isLoading && (
              <StagePager
                current={section}
                stageInfo={stageInfo}
                onGo={(id) => {
                  go(id);
                  document.getElementById("workspace-main")?.focus({ preventScroll: true });
                  window.scrollTo({ top: 0, behavior: scrollBehavior() });
                }}
              />
            )}
          </div>
          )}
        </main>
      </div>

      {showNextBar && (
        <NextStepBar
          step={nextStep}
          currentStage={section}
          onAct={actOnNextStep}
          busy={reviewCheck.checking && nextStep.tone === "waiting"}
          className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-30 md:hidden"
        />
      )}

      {/* Mobile: the five stages as a fixed tab bar */}
      <nav
        aria-label="Stages"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-rule bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm md:hidden"
      >
        {NAV_ORDER.map((id) => {
          const Icon = NAV_ICONS[id];
          const active = view === "stage" && section === id;
          const info = stageInfo[id];
          const locked = info.state === "locked";
          return (
            <button
              key={id}
              type="button"
              onClick={() => go(id)}
              disabled={locked}
              aria-current={active ? "step" : undefined}
              className={cn(
                "relative flex min-h-[60px] flex-col items-center justify-center gap-1 px-0.5 text-[13px] leading-tight font-medium transition-colors",
                active ? "text-ink" : locked ? "text-graphite/70" : "text-graphite"
              )}
            >
              {active && <span className="absolute inset-x-3 top-0 h-[2px] rounded-full bg-ink" aria-hidden="true" />}
              <span className="relative">
                <Icon className="h-5 w-5" aria-hidden="true" />
                {info.count > 0 ? (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[18px] rounded-full bg-ink px-1 text-center text-[12px] leading-[18px] font-semibold tabular-nums text-paper">
                    {info.count}
                    <span className="sr-only"> {info.countLabel}</span>
                  </span>
                ) : info.state === "done" || info.state === "waiting" ? (
                  <StageStateIcon state={info.state} className="absolute -top-1.5 -right-2.5 h-3.5 w-3.5 rounded-full bg-surface" />
                ) : null}
              </span>
              <span className="max-w-full truncate">{STAGE_LABELS[id]}</span>
              {STATE_WORDS[info.state] && <span className="sr-only">, {STATE_WORDS[info.state]}</span>}
            </button>
          );
        })}
      </nav>

      {toast && (
        <div
          key={toast.key}
          role="status"
          aria-live="polite"
          className={cn(
            "toast-in fixed left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2.5 rounded-[var(--radius-control)] bg-ink px-4 py-3 text-[15px] font-medium text-paper shadow-overlay",
            showNextBar ? "bottom-[136px] md:bottom-6" : "bottom-[88px] md:bottom-6"
          )}
        >
          {toast.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-confirmed-fill" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-missing-fill" aria-hidden="true" />
          )}
          <span>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.run();
                setToast(null);
              }}
              className="ml-1 rounded-[var(--radius-control)] px-2 py-0.5 font-semibold text-action-soft underline underline-offset-4 hover:text-paper"
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss"
            className="rounded p-0.5 text-paper/70 hover:text-paper"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {clientAlert && (
        <ClientChangeAlert
          alert={clientAlert}
          showProjectName={clientAlert.projectId !== activeProject.id}
          onReview={() => {
            openClientReview(clientAlert.projectId);
            setClientAlert(null);
          }}
          onDismiss={() => setClientAlert(null)}
        />
      )}

      <FloatingAssistant
        key={activeProject.id}
        project={activeProject}
        analysis={analysis}
        onApply={applyAssistantAction}
        onHistoryChange={(history) => updateActiveProject((p) => ({ ...p, voiceHistory: history }))}
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        aboveNextBar={showNextBar}
        isAnalyzing={isLoading}
        analysisError={error}
      />

      {spotTour && <SectionTour key={spotTour.key} tourKey={spotTour.key} steps={spotTour.steps} onClose={() => setSpotTour(null)} />}
      {showTour && (
        <WorkspaceTour
          steps={buildTourSteps({ agent: Boolean(userId && agent.snapshot?.enabled) })}
          onClose={() => setShowTour(false)}
          onShowStage={(stage) => {
            if (stage === "request" || hasAnalysis) go(stage);
          }}
        />
      )}
      <HistoryDrawer open={showHistory} onClose={closeHistory}>
        <ChangeHistoryTab
          project={activeProject}
          onCreateSnapshot={(label) => {
            updateActiveProject((p) => ({ ...p, versions: [createSnapshot(p, label), ...p.versions] }));
            showFeedback("success", `Saved snapshot "${label}".`);
          }}
        />
      </HistoryDrawer>

      <CommandPalette open={showCommandPalette} onClose={() => setShowCommandPalette(false)} commands={commands} />

      <SignOutDialog open={signingOut} onClose={() => setSigningOut(false)} onSignedOut={handleSignedOut} />
    </div>
  );
}
