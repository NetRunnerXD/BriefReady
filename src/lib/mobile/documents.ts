import { generateExportContent } from "@/lib/export/document-generator";
import { clientProposalMarkdown, internalEstimateMarkdown } from "@/lib/proposal/document";
import { approvedBaseline, buildProposalVersion, createProposalState, isBriefConfirmed, isVersionStale, latestVersion, proposalReadiness } from "@/lib/proposal/proposal";
import { formatHours, formatMoney } from "@/lib/proposal/settings";
import type { WorkspaceProject } from "@/types/project";

/*
 * The parts of the web workspace that are built from a project rather than stored on it:
 * the brief and spec documents, the build checklist, the proposal estimate and the history.
 * The Android app shows these read-only, so the numbers always match the web.
 */

export interface MobileDocument {
  title: string;
  markdown: string;
  /** Plain text, for .txt and .docx exports. */
  text: string;
}

/** The web's export scopes, in the order the web lists them. */
export const EXPORT_SCOPES = [
  "complete_brief",
  "complete_srs",
  "requirements_only",
  "clarification_questions",
  "checklist",
  "project_summary",
] as const;

export interface MobileBriefField {
  key: string;
  label: string;
  kind: "text" | "list";
  value: string;
  items: string[];
}

export interface MobileProposalSettings {
  businessName: string;
  businessNameIsPlaceholder: boolean;
  contactEmail: string;
  contactPhone: string;
  currency: string;
  hourlyRate: number;
  hourlyRateIsPlaceholder: boolean;
  contingencyPercent: number;
  taxLabel: string;
  taxPercent: number;
  hoursPerWeek: number;
  paymentTermsReviewed: boolean;
  briefConfirmed: boolean;
  briefConfirmedOutside: boolean;
}

export interface MobileChecklistTask {
  id: string;
  title: string;
  description: string;
  priority: string;
  category: string;
  completed: boolean;
}

export interface MobileProposal {
  number: number;
  /** Built just now for the app, not saved on the project. */
  draft: boolean;
  /** Built before the client signed off the brief. */
  preliminary: boolean;
  /** The scope changed since this version was made. */
  stale: boolean;
  total: string;
  hours: string;
  hoursRange: string;
  weeks: number;
  timelineFit: string;
  modules: Array<{ title: string; hours: string; cost: string; overhead: boolean }>;
  phases: Array<{ title: string; weeks: number; startWeek: number }>;
  payments: Array<{ label: string; percent: number; amount: string }>;
  subtotal: string;
  contingency: string;
  tax: string;
  budget: { text: string; status: string } | null;
  deadline: string | null;
  /** True when `markdown` is the client copy; otherwise it is your internal estimate. */
  clientReady: boolean;
  markdown: string;
  /** What stops approval right now, and what's worth a look. */
  blockers: string[];
  warnings: string[];
  settings: MobileProposalSettings;
  /** The last approved version, if any. */
  approvedNumber: number | null;
}

export interface MobileHistoryEntry {
  id: string;
  at: string;
  label: string;
  action: string;
  entity: string;
  by: string;
  detail: string | null;
}

export interface MobileDocuments {
  /** The brief as fields the app can edit. Empty before analysis. */
  briefFields: MobileBriefField[];
  exports: Array<MobileDocument & { scope: string }>;
  brief: MobileDocument;
  spec: MobileDocument;
  summary: MobileDocument;
  checklist: MobileChecklistTask[];
  proposal: MobileProposal | null;
  history: MobileHistoryEntry[];
}

const HISTORY_LIMIT = 100;

const BY: Record<string, string> = {
  user: "You",
  ai_assistant: "Assistant",
  clarification_sync: "Client answers",
  client_review: "Client",
  system: "BriefReady",
  agent: "AI agent",
};

function proposalFor(project: WorkspaceProject): MobileProposal | null {
  if (!project.analysis || project.analysis.requirements.length === 0) return null;
  const state = project.proposal ?? createProposalState();
  const saved = latestVersion(state);
  // An approved version is the one to send; otherwise show a live preview of today's scope, like the web.
  const baseline = approvedBaseline(state);
  const fresh = baseline && !isVersionStale(baseline, project) ? baseline : buildProposalVersion(project, state, new Date(), "pv-mobile");
  const version = fresh;
  const readiness = proposalReadiness(project, state, version);
  const st = state.settings;
  const s = version.settings;
  const money = (n: number) => formatMoney(n, s);
  return {
    number: version.number,
    draft: version.id === "pv-mobile",
    preliminary: version.preliminary,
    stale: saved ? isVersionStale(saved, project) && saved.status === "approved" : false,
    total: money(version.totals.total),
    hours: formatHours(version.totals.hours),
    hoursRange: `${formatHours(version.totals.hoursLow)}–${formatHours(version.totals.hoursHigh)}`,
    weeks: version.timeline.totalWeeks,
    timelineFit: version.timeline.fit,
    modules: version.modules.map((m) => ({
      title: m.title,
      hours: formatHours(m.hours),
      cost: money(m.cost),
      overhead: m.basis === "delivery_overhead",
    })),
    phases: version.timeline.phases.map((p) => ({ title: p.title, weeks: p.weeks, startWeek: p.startWeek })),
    payments: version.payments.map((p) => ({ label: p.label, percent: p.percent, amount: money(p.amount) })),
    subtotal: money(version.totals.subtotal),
    contingency: money(version.totals.contingency),
    tax: money(version.totals.tax),
    budget: version.budgetCheck ? { text: version.budgetCheck.text, status: version.budgetCheck.status } : null,
    deadline: version.timeline.clientDeadline?.text ?? null,
    // The client copy only exists for an approved version, as on the web.
    clientReady: version.status === "approved",
    markdown: version.status === "approved" ? clientProposalMarkdown(project, version) : internalEstimateMarkdown(project, version),
    blockers: version.status === "approved" ? [] : readiness.blockers,
    warnings: readiness.warnings,
    approvedNumber: baseline?.number ?? null,
    settings: {
      businessName: st.businessName,
      businessNameIsPlaceholder: st.businessNameIsPlaceholder,
      contactEmail: st.contactEmail,
      contactPhone: st.contactPhone,
      currency: st.currency,
      hourlyRate: st.hourlyRate,
      hourlyRateIsPlaceholder: st.hourlyRateIsPlaceholder,
      contingencyPercent: st.contingencyPercent,
      taxLabel: st.taxLabel,
      taxPercent: st.taxPercent,
      hoursPerWeek: st.hoursPerWeek,
      paymentTermsReviewed: st.paymentTermsReviewed,
      briefConfirmed: isBriefConfirmed(project, state),
      briefConfirmedOutside: Boolean(state.briefConfirmedOutside),
    },
  };
}

export function toMobileDocuments(project: WorkspaceProject): MobileDocuments {
  const doc = (scope: Parameters<typeof generateExportContent>[1]): MobileDocument => {
    const { title, markdown, text } = generateExportContent(project, scope);
    return { title, markdown, text };
  };
  return {
    briefFields: briefFields(project),
    exports: EXPORT_SCOPES.map((scope) => ({ scope, ...doc(scope) })),
    brief: doc("complete_brief"),
    spec: doc("complete_srs"),
    summary: doc("project_summary"),
    checklist: [...project.checklistTasks]
      .sort((a, b) => a.order - b.order)
      .map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        priority: t.priority,
        category: t.category,
        completed: t.completed,
      })),
    proposal: proposalFor(project),
    history: project.changeHistory.slice(0, HISTORY_LIMIT).map((h) => ({
      id: h.id,
      at: h.timestamp,
      label: h.entityLabel,
      action: h.action,
      entity: h.entityType,
      by: BY[h.source] ?? "BriefReady",
      detail: h.updatedValue ?? null,
    })),
  };
}

const BRIEF_LABELS: Array<[keyof NonNullable<WorkspaceProject["editableBrief"]>, string]> = [
  ["projectTitle", "Project title"],
  ["projectOverview", "Overview"],
  ["confirmedObjectives", "Objectives"],
  ["confirmedDeliverables", "Deliverables"],
  ["confirmedFeatures", "Features"],
  ["confirmedConstraints", "Constraints and decisions"],
  ["confirmedTimeline", "Timeline"],
  ["confirmedResponsibilities", "Responsibilities"],
  ["acceptanceCriteria", "Acceptance criteria"],
  ["openDecisions", "Open decisions"],
  ["scopeClarificationNotes", "Clarification notes"],
];

function briefFields(project: WorkspaceProject): MobileBriefField[] {
  const brief = project.editableBrief;
  if (!brief) return [];
  return BRIEF_LABELS.map(([key, label]) => {
    const v = brief[key] as unknown;
    return Array.isArray(v)
      ? { key, label, kind: "list" as const, value: "", items: (v as Array<{ text: string }>).map((i) => i.text) }
      : { key, label, kind: "text" as const, value: (v as { value: string }).value ?? "", items: [] };
  });
}
