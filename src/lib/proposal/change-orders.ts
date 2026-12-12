import type { WorkspaceProject } from "@/types/project";
import type {
  ChangeOrder,
  EstimatedModule,
  ModuleDelta,
  ModuleType,
  ProposalSettings,
  ProposalState,
  ProposalVersion,
  ScopeChange,
  ScopeItem,
} from "@/types/proposal";
import { collectScope, scopeFingerprint } from "./scope";
import { MODULE_TITLES, computeTotals, estimateScope } from "./estimator";
import { approvedBaseline, planTimeline } from "./proposal";
import { openChangeRequests, type ClientChangeRequest } from "@/lib/projects/client-review";

function newId(prefix: string, now: Date): string {
  const c = typeof globalThis.crypto === "object" ? globalThis.crypto : undefined;
  return c && typeof c.randomUUID === "function" ? c.randomUUID() : `${prefix}-${now.getTime()}`;
}

/** What an approved scope looks like now: the approved proposal plus approved change orders. */
export interface EffectiveBaseline {
  version: ProposalVersion;
  scope: ScopeItem[];
  modules: EstimatedModule[];
  settings: ProposalSettings;
  /** Change orders already approved on this version, oldest first. */
  approvedChangeOrders: ChangeOrder[];
}

export function effectiveBaseline(state: ProposalState | undefined): EffectiveBaseline | undefined {
  const version = approvedBaseline(state);
  if (!version || !state) return undefined;
  const approved = state.changeOrders
    .filter((c) => c.baselineVersionId === version.id && c.status === "approved")
    .sort((a, b) => a.number - b.number);
  const last = approved[approved.length - 1];
  return {
    version,
    scope: last ? last.scopeAfter : version.scope,
    modules: last ? last.modulesAfter : version.modules,
    settings: version.settings,
    approvedChangeOrders: approved,
  };
}

/** Only items with a client quote are priced, so only they can change the price. */
function priced(scope: ScopeItem[]): ScopeItem[] {
  return scope.filter((s) => s.role !== "build" || s.hasClientQuote);
}

/** Added, removed and changed scope between two snapshots. */
export function detectScopeChanges(before: ScopeItem[], after: ScopeItem[]): ScopeChange[] {
  const old = new Map(before.map((s) => [s.id, s]));
  const now = new Map(after.map((s) => [s.id, s]));
  const changes: ScopeChange[] = [];
  for (const item of after) {
    const prev = old.get(item.id);
    if (!prev) {
      changes.push({
        id: `chg-add-${item.id}`,
        kind: "added",
        scopeItemId: item.id,
        title: item.title,
        after: item.text,
        evidence: item.evidence,
        hasClientQuote: item.hasClientQuote,
      });
    } else if (prev.text.trim() !== item.text.trim() || prev.role !== item.role) {
      changes.push({
        id: `chg-mod-${item.id}`,
        kind: "modified",
        scopeItemId: item.id,
        title: item.title,
        before: prev.text,
        after: item.text,
        evidence: item.evidence,
        hasClientQuote: item.hasClientQuote,
      });
    }
  }
  for (const item of before) {
    if (now.has(item.id)) continue;
    changes.push({
      id: `chg-rem-${item.id}`,
      kind: "removed",
      scopeItemId: item.id,
      title: item.title,
      before: item.text,
      evidence: item.evidence,
      // A removal is backed by the brief no longer having the item; the old quote stays for context.
      hasClientQuote: true,
    });
  }
  return changes;
}

export interface ScopeChangeSignals {
  /** Priced changes since the approved proposal (and approved change orders). */
  changes: ScopeChange[];
  /** New asks without a client quote; they need one before they can be priced. */
  heldBack: ScopeChange[];
  /** Change requests from the review link the user hasn't handled; they change the brief first. */
  clientRequests: ClientChangeRequest[];
}

export function scopeChangeSignals(project: WorkspaceProject, state: ProposalState | undefined): ScopeChangeSignals {
  const base = effectiveBaseline(state);
  const clientRequests = openChangeRequests(project);
  if (!base) return { changes: [], heldBack: [], clientRequests };
  const current = collectScope(project);
  const changes = detectScopeChanges(priced(base.scope), priced(current));
  const baseIds = new Set(base.scope.map((s) => s.id));
  const heldBack = current
    .filter((s) => s.role === "build" && !s.hasClientQuote)
    .filter((s) => !baseIds.has(s.id) || base.scope.find((b) => b.id === s.id)?.text !== s.text)
    .map((s) => ({
      id: `chg-held-${s.id}`,
      kind: "added" as const,
      scopeItemId: s.id,
      title: s.title,
      after: s.text,
      evidence: s.evidence,
      hasClientQuote: false,
    }));
  return { changes, heldBack, clientRequests };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

const OVERHEADS: ModuleType[] = ["project_management", "qa", "launch"];

/**
 * Prices the change: each module moves by the difference the estimator sees between the old and
 * new scope, on top of the hours already agreed (so the user's overrides carry forward).
 * Priced at the rate in the approved proposal.
 */
function priceChange(base: EffectiveBaseline, current: ScopeItem[]) {
  const settings = base.settings;
  const before = estimateScope(priced(base.scope), settings);
  const after = estimateScope(priced(current), settings);
  const expected = (mods: EstimatedModule[], t: ModuleType) => mods.find((m) => m.type === t)?.hoursExpected ?? 0;

  const types = new Set<ModuleType>();
  for (const m of [...base.modules, ...after.modules]) if (m.basis === "client_scope") types.add(m.type);

  const modulesAfter: EstimatedModule[] = [];
  const deltas: ModuleDelta[] = [];
  for (const type of types) {
    const agreed = base.modules.find((m) => m.type === type);
    const est = after.modules.find((m) => m.type === type);
    const hoursBefore = agreed?.hours ?? 0;
    let hoursAfter: number;
    if (!est) hoursAfter = 0;
    else if (!agreed) hoursAfter = est.hoursExpected;
    else hoursAfter = Math.max(0, hoursBefore + expected(after.modules, type) - expected(before.modules, type));
    hoursAfter = round1(hoursAfter);
    if (est) {
      modulesAfter.push({
        ...est,
        ...(agreed?.overrideHours !== undefined ? { overrideHours: hoursAfter } : {}),
        hours: hoursAfter,
        cost: Math.round(hoursAfter * settings.hourlyRate),
      });
    }
    if (hoursAfter !== hoursBefore) {
      deltas.push({
        type,
        title: MODULE_TITLES[type],
        hoursBefore,
        hoursAfter,
        hoursDelta: round1(hoursAfter - hoursBefore),
        costDelta: Math.round(hoursAfter * settings.hourlyRate) - Math.round(hoursBefore * settings.hourlyRate),
      });
    }
  }

  const buildBefore = base.modules.filter((m) => m.basis === "client_scope").reduce((a, m) => a + m.hours, 0);
  const buildAfter = modulesAfter.reduce((a, m) => a + m.hours, 0);
  for (const type of OVERHEADS) {
    const agreed = base.modules.find((m) => m.type === type);
    const hoursBefore = agreed?.hours ?? 0;
    let hoursAfter: number;
    if (buildAfter <= 0) hoursAfter = 0;
    else if (type === "launch") hoursAfter = agreed ? hoursBefore : settings.launchHours;
    else {
      const pct = type === "qa" ? settings.qaPercent : settings.projectManagementPercent;
      hoursAfter = Math.max(0, hoursBefore + ((buildAfter - buildBefore) * pct) / 100);
    }
    hoursAfter = round1(hoursAfter);
    if (hoursAfter > 0) {
      modulesAfter.push({
        type,
        title: MODULE_TITLES[type],
        basis: "delivery_overhead",
        contributions: [],
        hoursLow: hoursAfter,
        hoursExpected: hoursAfter,
        hoursHigh: hoursAfter,
        hours: hoursAfter,
        cost: Math.round(hoursAfter * settings.hourlyRate),
      });
    }
    if (hoursAfter !== hoursBefore) {
      deltas.push({
        type,
        title: MODULE_TITLES[type],
        hoursBefore,
        hoursAfter,
        hoursDelta: round1(hoursAfter - hoursBefore),
        costDelta: Math.round(hoursAfter * settings.hourlyRate) - Math.round(hoursBefore * settings.hourlyRate),
      });
    }
  }

  const totalsBefore = computeTotals(base.modules, settings);
  const totalsAfter = computeTotals(modulesAfter, settings);
  return { modulesAfter, deltas, totalsBefore, totalsAfter };
}

/**
 * Drafts a change order against the approved proposal when the confirmed scope has moved.
 * Returns null when nothing priced has changed. An existing draft is replaced, keeping its number.
 */
export function draftChangeOrder(
  project: WorkspaceProject,
  state: ProposalState,
  now: Date = new Date(),
  id: string = newId("co", now)
): ChangeOrder | null {
  const base = effectiveBaseline(state);
  if (!base) return null;
  const signals = scopeChangeSignals(project, state);
  if (signals.changes.length === 0) return null;
  const current = collectScope(project);
  const { modulesAfter, deltas, totalsBefore, totalsAfter } = priceChange(base, current);

  const weeksBefore = planTimeline(base.modules, base.scope, base.settings, now).totalWeeks;
  const weeksAfter = planTimeline(modulesAfter, current, base.settings, now).totalWeeks;

  const existingDraft = state.changeOrders.find((c) => c.status === "draft" && c.baselineVersionId === base.version.id);
  const number = existingDraft?.number ?? state.changeOrders.reduce((a, c) => Math.max(a, c.number), 0) + 1;
  const subtotalDelta = totalsAfter.subtotal - totalsBefore.subtotal;
  return {
    id: existingDraft?.id ?? id,
    number,
    createdAt: now.toISOString(),
    status: "draft",
    baselineVersionId: base.version.id,
    baselineFingerprint: scopeFingerprint(base.scope),
    changes: signals.changes,
    moduleDeltas: deltas,
    hoursDelta: round1(totalsAfter.hours - totalsBefore.hours),
    subtotalDelta,
    contingencyDelta: totalsAfter.contingency - totalsBefore.contingency,
    taxDelta: totalsAfter.tax - totalsBefore.tax,
    totalDelta: totalsAfter.total - totalsBefore.total,
    weeksDelta: weeksAfter - weeksBefore,
    scopeAfter: current,
    scopeAfterFingerprint: scopeFingerprint(current),
    modulesAfter,
    heldBack: signals.heldBack,
  };
}

/** Puts a drafted change order on the state, replacing an older draft for the same baseline. */
export function upsertChangeOrder(state: ProposalState, order: ChangeOrder): ProposalState {
  const others = state.changeOrders.filter((c) => c.id !== order.id);
  return { ...state, changeOrders: [...others, order].sort((a, b) => a.number - b.number) };
}

export function isChangeOrderStale(order: ChangeOrder, project: WorkspaceProject): boolean {
  return order.scopeAfterFingerprint !== scopeFingerprint(collectScope(project));
}

/** The user approves the change order; it becomes part of the agreed scope and price. */
export function decideChangeOrder(
  project: WorkspaceProject,
  state: ProposalState,
  orderId: string,
  decision: "approved" | "dismissed",
  now: Date = new Date()
): { ok: true; state: ProposalState } | { ok: false; reason: string } {
  const order = state.changeOrders.find((c) => c.id === orderId);
  if (!order) return { ok: false, reason: "That change order no longer exists." };
  if (order.status !== "draft") return { ok: false, reason: "That change order was already decided." };
  if (decision === "approved") {
    if (isChangeOrderStale(order, project)) return { ok: false, reason: "The brief changed after this change order was drafted. Draft it again." };
    const base = effectiveBaseline(state);
    if (!base || base.version.id !== order.baselineVersionId || scopeFingerprint(base.scope) !== order.baselineFingerprint) {
      return { ok: false, reason: "The approved proposal changed. Draft the change order again." };
    }
  }
  return {
    ok: true,
    state: {
      ...state,
      changeOrders: state.changeOrders.map((c) => (c.id === orderId ? { ...c, status: decision, decidedAt: now.toISOString() } : c)),
    },
  };
}
