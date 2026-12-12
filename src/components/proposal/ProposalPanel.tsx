"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Circle,
  FileDown,
  Minus,
  Pencil,
  Plus,
  Printer,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { inputClasses } from "@/components/ui/Field";
import { cn } from "@/lib/cn";
import { downloadTextFile } from "@/lib/export/document-generator";
import { buildRefineInput, mergeAiSuggestions } from "@/lib/proposal/ai-refine";
import {
  decideChangeOrder,
  draftChangeOrder,
  isChangeOrderStale,
  scopeChangeSignals,
  upsertChangeOrder,
} from "@/lib/proposal/change-orders";
import {
  changeOrderMarkdown,
  clientProposalMarkdown,
  internalEstimateMarkdown,
  proposalHtml,
  proposalTitle,
} from "@/lib/proposal/document";
import {
  approveVersion,
  approvedBaseline,
  buildProposalVersion,
  createProposalState,
  isBriefConfirmed,
  isVersionStale,
  proposalReadiness,
  quotesFor,
} from "@/lib/proposal/proposal";
import {
  formatHours,
  formatMoney,
  loadDefaultSettings,
  normalizeSettings,
  saveDefaultSettings,
  settingsBlockers,
} from "@/lib/proposal/settings";
import type { WorkspaceProject } from "@/types/project";
import type {
  AiModuleSuggestion,
  ChangeOrder,
  EstimatedModule,
  ModuleType,
  PaymentMilestone,
  ProposalLine,
  ProposalSettings,
  ProposalState,
  ProposalVersion,
} from "@/types/proposal";

type Feedback = (type: "success" | "error", message: string) => void;

interface ProposalPanelProps {
  project: WorkspaceProject;
  onChange: (next: ProposalState) => void;
  onFeedback: Feedback;
}

const PREVIEW_ID = "preview";

/** Common currencies, each with the locale that formats it the way its users expect. */
const CURRENCIES: Array<{ code: string; locale: string; label: string }> = [
  { code: "INR", locale: "en-IN", label: "Indian rupee (₹)" },
  { code: "USD", locale: "en-US", label: "US dollar ($)" },
  { code: "EUR", locale: "en-IE", label: "Euro (€)" },
  { code: "GBP", locale: "en-GB", label: "British pound (£)" },
  { code: "AUD", locale: "en-AU", label: "Australian dollar (A$)" },
  { code: "CAD", locale: "en-CA", label: "Canadian dollar (C$)" },
  { code: "SGD", locale: "en-SG", label: "Singapore dollar (S$)" },
  { code: "AED", locale: "en-AE", label: "UAE dirham (AED)" },
];

/** One-click payment schedules, so most people never have to type percentages. */
const PAYMENT_PRESETS: Array<{ label: string; milestones: Array<Omit<PaymentMilestone, "id">> }> = [
  {
    label: "40 / 30 / 30",
    milestones: [
      { label: "On signing", percent: 40 },
      { label: "On design approval", percent: 30 },
      { label: "On launch", percent: 30 },
    ],
  },
  {
    label: "50 / 50",
    milestones: [
      { label: "On signing", percent: 50 },
      { label: "On launch", percent: 50 },
    ],
  },
  { label: "All upfront", milestones: [{ label: "On signing", percent: 100 }] },
];

function fileSafe(name: string): string {
  return name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "proposal";
}

/** Opens a printable copy in a new tab from a blob, so the page runs no code of ours. */
function openPrintable(html: string): void {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  window.open(url, "_blank", "noopener,noreferrer");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function ProposalPanel({ project, onChange, onFeedback }: ProposalPanelProps) {
  // Until the user saves anything, the proposal starts from their saved defaults (or the placeholders).
  const [initialSettings] = useState<ProposalSettings>(() => loadDefaultSettings());
  const state: ProposalState = project.proposal ?? createProposalState(initialSettings);
  const settings = normalizeSettings(state.settings);

  const rateProblems = settingsBlockers(settings);
  const [editingRates, setEditingRates] = useState(() => rateProblems.length > 0);
  const [aiSuggestions, setAiSuggestions] = useState<AiModuleSuggestion[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const ratesRef = useRef<HTMLElement>(null);

  const preview = useMemo(() => buildProposalVersion(project, state, new Date(), PREVIEW_ID), [project, state]);
  const readiness = useMemo(() => proposalReadiness(project, state, preview), [project, state, preview]);
  const baseline = approvedBaseline(state);
  const signals = useMemo(() => scopeChangeSignals(project, state), [project, state]);
  const money = (n: number) => formatMoney(n, settings);

  const update = (next: ProposalState) => onChange(next);
  const updateSettings = (patch: Partial<ProposalSettings>) =>
    update({ ...state, settings: normalizeSettings({ ...settings, ...patch }) });

  const setOverride = (type: ModuleType, hours: number | undefined) => {
    const overrides = { ...(state.overrides ?? {}) };
    if (hours === undefined) delete overrides[type];
    else overrides[type] = Math.max(0, Math.round(hours * 2) / 2);
    update({ ...state, overrides });
  };

  const openRates = () => {
    setEditingRates(true);
    requestAnimationFrame(() => ratesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const handleApprove = () => {
    const version = buildProposalVersion(project, state);
    const withVersion = { ...state, versions: [...state.versions, version] };
    const result = approveVersion(project, withVersion, version.id);
    if (!result.ok) {
      onFeedback("error", result.blockers[0] ?? "This proposal isn't ready yet.");
      return;
    }
    update(result.state);
    onFeedback("success", `Proposal v${version.number} is approved. Download or print it below to send to your client.`);
  };

  const exportClient = (version: ProposalVersion, kind: "md" | "print") => {
    const md = clientProposalMarkdown(project, version);
    const title = `${proposalTitle(project)} v${version.number}`;
    if (kind === "md") downloadTextFile(`${fileSafe(title)}.md`, md, "text/markdown;charset=utf-8");
    else openPrintable(proposalHtml(md, version.settings, title));
  };

  const exportInternal = (version: ProposalVersion) => {
    downloadTextFile(
      `${fileSafe(proposalTitle(project))}-internal-estimate.md`,
      internalEstimateMarkdown(project, version),
      "text/markdown;charset=utf-8"
    );
  };

  const exportChangeOrder = (order: ChangeOrder, kind: "md" | "print") => {
    const s = state.versions.find((v) => v.id === order.baselineVersionId)?.settings ?? settings;
    const md = changeOrderMarkdown(project, order, s);
    const title = `${proposalTitle(project)} CO-${order.number}`;
    if (kind === "md") downloadTextFile(`${fileSafe(title)}.md`, md, "text/markdown;charset=utf-8");
    else openPrintable(proposalHtml(md, s, title));
  };

  const handleDraftChangeOrder = () => {
    const order = draftChangeOrder(project, state);
    if (!order) {
      onFeedback("error", "Nothing priced has changed since the approved proposal.");
      return;
    }
    update(upsertChangeOrder(state, order));
    onFeedback("success", `Change order CO-${order.number} is drafted for your review.`);
  };

  const handleDecide = (order: ChangeOrder, decision: "approved" | "dismissed") => {
    const result = decideChangeOrder(project, state, order.id, decision);
    if (!result.ok) {
      onFeedback("error", result.reason);
      return;
    }
    update(result.state);
    onFeedback("success", decision === "approved" ? `CO-${order.number} is approved.` : `CO-${order.number} is dismissed.`);
  };

  const askAi = async () => {
    setAiBusy(true);
    try {
      const res = await fetch("/api/proposal/refine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectTitle: proposalTitle(project), modules: buildRefineInput(preview.modules, preview.scope) }),
      });
      const data = (await res.json().catch(() => null)) as { mode?: string; reply?: unknown; reason?: string; error?: string } | null;
      if (!res.ok || !data) {
        onFeedback("error", data?.error ?? "The AI check couldn't run just now.");
        return;
      }
      if (data.mode !== "ai") {
        onFeedback("error", data.reason ?? "The AI check isn't available, so the estimate stays rule-based.");
        return;
      }
      const suggestions = mergeAiSuggestions(preview.modules, data.reply);
      setAiSuggestions(suggestions);
      onFeedback(
        "success",
        suggestions.length ? `The AI suggested ${plural(suggestions.length, "change")}. Review them under the estimate.` : "The AI agreed with the estimate."
      );
    } catch {
      onFeedback("error", "The AI check couldn't run just now.");
    } finally {
      setAiBusy(false);
    }
  };

  const resolveSuggestion = (s: AiModuleSuggestion, accept: boolean) => {
    if (accept) setOverride(s.moduleType, s.suggestedHours);
    setAiSuggestions((list) => list.filter((x) => x.moduleType !== s.moduleType));
  };

  const confirmed = isBriefConfirmed(project, state);
  const buildModules = preview.modules.filter((m) => m.basis === "client_scope");
  const overheadModules = preview.modules.filter((m) => m.basis === "delivery_overhead");
  const hasEstimate = buildModules.length > 0;
  const anyOverride = buildModules.some((m) => m.overrideHours !== undefined);
  const overheadCost = overheadModules.reduce((a, m) => a + m.cost, 0);
  const overheadHours = overheadModules.reduce((a, m) => a + m.hours, 0);
  const ratesDone = rateProblems.length === 0;
  const otherBlockers = readiness.blockers.filter((b) => !rateProblems.includes(b));
  const latest = state.versions.length ? state.versions[state.versions.length - 1] : undefined;

  return (
    <div className="space-y-5">
      <header className="max-w-[64ch]">
        <h2 className="text-[20px] font-semibold text-ink">Proposal and estimate</h2>
        <p className="mt-1 text-[15px] text-graphite">
          Turn the confirmed brief into a priced quote in three steps. Only what the client actually asked for is priced, and
          nothing goes to them until you approve it.
        </p>
      </header>

      {hasEstimate && (
        <SummaryCard
          total={money(preview.totals.total)}
          preliminary={preview.preliminary}
          hours={preview.totals.hours}
          hoursLow={preview.totals.hoursLow}
          hoursHigh={preview.totals.hoursHigh}
          weeks={preview.timeline.totalWeeks}
          hoursPerWeek={settings.hoursPerWeek}
          deadline={preview.timeline.clientDeadline?.text}
          fit={preview.timeline.fit}
          budget={preview.budgetCheck}
          placeholderRate={settings.hourlyRateIsPlaceholder}
          onSetRate={openRates}
        />
      )}

      {/* Step 1 */}
      <Step
        ref={ratesRef}
        number={1}
        title="Your rate and terms"
        done={ratesDone}
        summary={
          ratesDone ? (
            <>
              {settings.businessName} · {money(settings.hourlyRate)} an hour · {settings.hoursPerWeek} h a week ·{" "}
              {settings.paymentMilestones.map((m) => `${m.percent}%`).join(" / ")} payments
            </>
          ) : (
            `${plural(rateProblems.length, "thing")} to set before you can send a quote.`
          )
        }
        action={
          !editingRates && (
            <Button size="sm" variant="secondary" onClick={() => setEditingRates(true)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
            </Button>
          )
        }
      >
        {editingRates && (
          <RatesForm
            settings={settings}
            problems={rateProblems}
            onChange={updateSettings}
            onDone={() => setEditingRates(false)}
            onFeedback={onFeedback}
          />
        )}
      </Step>

      {/* Step 2 */}
      <Step
        number={2}
        title="Check the estimate"
        done={hasEstimate}
        summary={
          hasEstimate
            ? `Built from ${plural(buildModules.length, "part")} of the brief. Adjust any hours that look wrong.`
            : "Nothing confirmed to price yet."
        }
        action={
          hasEstimate && (
            <Button variant="quiet" size="sm" onClick={askAi} loading={aiBusy}>
              <Sparkles className="h-4 w-4" aria-hidden="true" /> Ask AI to double-check
            </Button>
          )
        }
      >
        {!hasEstimate ? (
          <p className="text-[15px] text-graphite">
            Confirm requirements in Review, or apply the client&apos;s answers in Questions. Each confirmed item becomes a line
            here.
          </p>
        ) : (
          <>
            {aiSuggestions.length > 0 && (
              <div className="mb-4 space-y-2 rounded-[var(--radius-control)] border border-action/30 bg-action-soft/40 p-3">
                <p className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                  <Sparkles className="h-4 w-4 text-action" aria-hidden="true" /> The AI suggests
                </p>
                {aiSuggestions.map((s) => {
                  const m = preview.modules.find((x) => x.type === s.moduleType);
                  return (
                    <div key={s.moduleType} className="flex flex-wrap items-start justify-between gap-2 text-[14px]">
                      <p className="max-w-[60ch]">
                        <span className="font-semibold">{m?.title}:</span> {formatHours(s.suggestedHours)} instead of{" "}
                        {formatHours(m?.hours ?? 0)}. <span className="text-graphite">{s.reason}</span>
                      </p>
                      <div className="flex gap-1">
                        <Button size="sm" variant="secondary" onClick={() => resolveSuggestion(s, true)}>
                          Use it
                        </Button>
                        <Button size="sm" variant="quiet" onClick={() => resolveSuggestion(s, false)}>
                          Keep mine
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <ul className="divide-y divide-rule rounded-[var(--radius-control)] border border-rule">
              {buildModules.map((m) => (
                <ModuleRow key={m.type} module={m} money={money} onChange={setOverride} />
              ))}
            </ul>

            <details className="group mt-3 rounded-[var(--radius-control)] border border-rule">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-[14px]">
                <span>
                  <span className="font-semibold text-ink">How the total is worked out</span>
                  <span className="text-graphite">
                    {" "}
                    · project management, testing and launch add {formatHours(overheadHours)}
                  </span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-graphite transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <dl className="space-y-1 border-t border-rule px-3 py-3 text-[14px]">
                <Row label={`Build work (${formatHours(preview.totals.buildHours)})`} value={money(preview.totals.subtotal - overheadCost)} />
                {overheadModules.map((m) => (
                  <Row key={m.type} label={`${m.title} (${formatHours(m.hours)})`} value={money(m.cost)} muted />
                ))}
                <Row label={`Contingency, ${settings.contingencyPercent}% for surprises`} value={money(preview.totals.contingency)} muted />
                {settings.taxPercent > 0 && (
                  <Row label={`${settings.taxLabel} ${settings.taxPercent}%`} value={money(preview.totals.tax)} muted />
                )}
                <Row label="Total" value={money(preview.totals.total)} strong />
                <p className="pt-1 text-[13px] text-graphite">
                  Change these percentages under Step 1 → More options.
                </p>
              </dl>
            </details>

            <details className="group mt-3 rounded-[var(--radius-control)] border border-rule">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-[14px]">
                <span>
                  <span className="font-semibold text-ink">What the client will see</span>
                  <span className="text-graphite"> · what&apos;s included, what isn&apos;t, and what&apos;s still open</span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-graphite transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="border-t border-rule px-3 pb-3">
                {preview.parts.scope.map((group) => (
                  <ScopeList key={group.moduleType} title={group.title} lines={group.lines} />
                ))}
                <ScopeList title="Done when" lines={preview.parts.acceptance} />
                <ScopeList title="Assumptions" lines={preview.parts.assumptions} />
                <ScopeList title="Not included" lines={preview.parts.exclusions} />
                <ScopeList title="Still to confirm with the client" lines={preview.parts.openQuestions ?? []} />
                {preview.parts.heldBack.length > 0 && (
                  <ScopeList title="Only you see this: left out because the client didn't ask for it directly" lines={preview.parts.heldBack} muted />
                )}
              </div>
            </details>

            <div className="mt-3 flex flex-wrap gap-2">
              {anyOverride && (
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => update({ ...state, overrides: {} })}
                >
                  Reset all hours to the estimate
                </Button>
              )}
              <Button size="sm" variant="quiet" onClick={() => exportInternal(preview)}>
                <FileDown className="h-4 w-4" aria-hidden="true" /> Download internal breakdown
              </Button>
            </div>
          </>
        )}
      </Step>

      {/* Step 3 */}
      <Step
        number={3}
        title="Approve and send"
        done={Boolean(latest && latest.status === "approved" && !isVersionStale(latest, project))}
        summary={
          readiness.blockers.length === 0
            ? "Ready for your approval."
            : `${plural(readiness.blockers.length, "thing")} left before you can approve.`
        }
      >
        <ul className="space-y-2 text-[14px]">
          <CheckItem ok={ratesDone} label="Your rate, business name and payment terms are set">
            {!ratesDone && (
              <Button size="sm" variant="secondary" onClick={openRates}>
                Set them
              </Button>
            )}
          </CheckItem>
          <CheckItem ok={hasEstimate} label="There's confirmed work to price" />
          <CheckItem
            ok={confirmed}
            label={confirmed ? "The client has confirmed the brief" : "The client hasn't approved the brief in BriefReady yet"}
          >
            {!confirmed && (
              <label className="flex items-start gap-2 text-graphite">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={Boolean(state.briefConfirmedOutside)}
                  onChange={(e) => update({ ...state, briefConfirmedOutside: e.target.checked })}
                />
                <span>They confirmed it another way, for example by email or in a call.</span>
              </label>
            )}
          </CheckItem>
          {otherBlockers
            .filter((b) => !b.startsWith("The client hasn't approved the brief") && !b.startsWith("There's nothing confirmed"))
            .map((b) => (
              <CheckItem key={b} ok={false} label={b} />
            ))}
        </ul>

        {readiness.warnings.length > 0 && (
          <ul className="mt-3 space-y-1 text-[14px] text-graphite">
            {readiness.warnings.map((w) => (
              <li key={w} className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-unclear" aria-hidden="true" />
                {w}
              </li>
            ))}
          </ul>
        )}

        {readiness.blockers.length === 0 && (
          <p className="mt-3 flex items-center gap-2 text-[14px] text-confirmed">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Ready for your approval.
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={handleApprove} disabled={readiness.blockers.length > 0}>
            Approve for client
          </Button>
          {hasEstimate && readiness.blockers.length === 0 && (
            <span className="text-[14px] text-graphite">Saves v{state.versions.length + 1} at {money(preview.totals.total)}.</span>
          )}
        </div>

        {state.versions.length > 0 && (
          <div className="mt-5 border-t border-rule pt-4">
            <p className="text-[14px] font-semibold text-ink">Approved versions</p>
            <ul className="mt-2 space-y-2">
              {[...state.versions].reverse().map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
                  <span>
                    <span className="font-semibold">v{v.number}</span> · {money(v.totals.total)} ·{" "}
                    {v.approvedAt ? new Date(v.approvedAt).toLocaleDateString(settings.locale) : "draft"}
                    {v.id === baseline?.id && isVersionStale(v, project) && (
                      <span className="text-unclear"> · the brief has changed since</span>
                    )}
                  </span>
                  {v.status === "approved" && (
                    <span className="flex gap-1">
                      <Button size="sm" variant="secondary" onClick={() => exportClient(v, "print")}>
                        <Printer className="h-4 w-4" aria-hidden="true" /> Print or save as PDF
                      </Button>
                      <Button size="sm" variant="quiet" onClick={() => exportClient(v, "md")}>
                        Markdown
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Step>

      {baseline && (
        <section aria-labelledby="co-heading" className="rounded-[var(--radius-panel)] border border-rule bg-surface p-4 sm:p-5">
          <h3 id="co-heading" className="text-[16px] font-semibold text-ink">
            Changes after approval
          </h3>
          <p className="mt-0.5 text-[14px] text-graphite">
            When the brief changes after v{baseline.number}, draft a change order so the client approves the extra cost.
          </p>
          {signals.changes.length === 0 && signals.heldBack.length === 0 && signals.clientRequests.length === 0 ? (
            <p className="mt-3 text-[14px] text-graphite">Nothing has changed since then.</p>
          ) : (
            <div className="mt-3 space-y-2 text-[14px]">
              {signals.changes.length > 0 && (
                <p className="text-ink">
                  {plural(signals.changes.length, "priced change")}: {signals.changes.map((c) => c.title).join("; ")}.
                </p>
              )}
              {signals.heldBack.length > 0 && (
                <p className="text-graphite">
                  {plural(signals.heldBack.length, "new ask")} not priced yet, because the client hasn&apos;t said{" "}
                  {signals.heldBack.length === 1 ? "it" : "them"} in their own words: {signals.heldBack.map((c) => c.title).join("; ")}.
                </p>
              )}
              {signals.clientRequests.length > 0 && (
                <p className="text-graphite">
                  The client asked for {signals.clientRequests.length === 1 ? "a change" : `${signals.clientRequests.length} changes`} on
                  the review link. Update the brief first, then draft a change order.
                </p>
              )}
              {signals.changes.length > 0 && (
                <Button size="sm" onClick={handleDraftChangeOrder}>
                  Draft change order
                </Button>
              )}
            </div>
          )}

          {state.changeOrders.length > 0 && (
            <ul className="mt-3 space-y-3">
              {[...state.changeOrders].reverse().map((o) => (
                <ChangeOrderRow
                  key={o.id}
                  order={o}
                  stale={o.status === "draft" && isChangeOrderStale(o, project)}
                  money={money}
                  onApprove={() => handleDecide(o, "approved")}
                  onDismiss={() => handleDecide(o, "dismissed")}
                  onExport={(kind) => exportChangeOrder(o, kind)}
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function SummaryCard({
  total,
  preliminary,
  hours,
  hoursLow,
  hoursHigh,
  weeks,
  hoursPerWeek,
  deadline,
  fit,
  budget,
  placeholderRate,
  onSetRate,
}: {
  total: string;
  preliminary: boolean;
  hours: number;
  hoursLow: number;
  hoursHigh: number;
  weeks: number;
  hoursPerWeek: number;
  deadline?: string;
  fit: "fits" | "tight" | "over" | "unknown";
  budget?: ProposalVersion["budgetCheck"];
  placeholderRate: boolean;
  onSetRate: () => void;
}) {
  const fitTone = fit === "over" ? "bad" : fit === "tight" ? "warn" : fit === "fits" ? "good" : undefined;
  const budgetTone =
    budget?.status === "over" ? "bad" : budget?.status === "within" ? "good" : budget?.status === "under_min" ? "warn" : undefined;
  return (
    <section
      aria-label="Estimate summary"
      className="grid gap-4 rounded-[var(--radius-panel)] border border-rule bg-surface p-4 sm:grid-cols-3 sm:p-5"
    >
      <div>
        <p className="text-[13px] text-graphite">Quote total{preliminary ? " (preliminary)" : ""}</p>
        <p className="mt-0.5 text-[28px] leading-tight font-semibold tabular-nums text-ink">{total}</p>
        {placeholderRate ? (
          <button type="button" onClick={onSetRate} className="mt-1 text-[13px] font-medium text-unclear underline">
            Uses a placeholder rate. Set yours
          </button>
        ) : (
          <p className="mt-1 text-[13px] text-graphite">Includes contingency{preliminary ? "" : " and extras"}</p>
        )}
      </div>
      <div>
        <p className="text-[13px] text-graphite">Time</p>
        <p className="mt-0.5 text-[20px] font-semibold text-ink">About {plural(weeks, "week")}</p>
        <p className="mt-1 text-[13px] text-graphite">
          {formatHours(hours)} (likely {Math.round(hoursLow)}–{Math.round(hoursHigh)} h) at {hoursPerWeek} h a week
        </p>
        {deadline && <Verdict tone={fitTone} text={`Client wants: “${deadline}”`} result={fit === "fits" ? "Fits" : fit === "tight" ? "Tight" : fit === "over" ? "Runs over" : undefined} />}
      </div>
      <div>
        <p className="text-[13px] text-graphite">Client budget</p>
        {budget ? (
          <>
            <p className="mt-0.5 text-[20px] font-semibold text-ink">
              {budget.status === "within" ? "Within budget" : budget.status === "over" ? "Over budget" : budget.status === "under_min" ? "Below their range" : "Unclear amount"}
            </p>
            <Verdict tone={budgetTone} text={`They said: “${budget.text}”`} />
          </>
        ) : (
          <>
            <p className="mt-0.5 text-[20px] font-semibold text-graphite">Not given</p>
            <p className="mt-1 text-[13px] text-graphite">Worth asking before you send the quote.</p>
          </>
        )}
      </div>
    </section>
  );
}

function Verdict({ tone, text, result }: { tone?: "good" | "warn" | "bad"; text: string; result?: string }) {
  return (
    <p className="mt-1 text-[13px] text-graphite">
      {result && (
        <span
          className={cn(
            "mr-1.5 rounded-full px-1.5 py-px text-[12px] font-semibold",
            tone === "good" && "bg-confirmed-wash text-confirmed",
            tone === "warn" && "bg-unclear-wash text-unclear",
            tone === "bad" && "bg-missing-wash text-missing"
          )}
        >
          {result}
        </span>
      )}
      {text.length > 90 ? `${text.slice(0, 90)}…”` : text}
    </p>
  );
}

function Step({
  ref,
  number,
  title,
  done,
  summary,
  action,
  children,
}: {
  ref?: React.Ref<HTMLElement>;
  number: number;
  title: string;
  done: boolean;
  summary: React.ReactNode;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const id = `proposal-step-${number}`;
  return (
    <section ref={ref} aria-labelledby={id} className="scroll-mt-24 rounded-[var(--radius-panel)] border border-rule bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className={cn(
              "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold",
              done ? "border-confirmed bg-confirmed-wash text-confirmed" : "border-rule-strong text-ink"
            )}
          >
            {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : number}
          </span>
          <div className="min-w-0">
            <h3 id={id} className="text-[16px] font-semibold text-ink">
              <span className="sr-only">Step {number}: </span>
              {title}
            </h3>
            <p className="mt-0.5 text-[14px] text-graphite">{summary}</p>
          </div>
        </div>
        {action}
      </div>
      {children && <div className="mt-4 sm:pl-9">{children}</div>}
    </section>
  );
}

function CheckItem({ ok, label, children }: { ok: boolean; label: string; children?: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      {ok ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-confirmed" aria-label="Done" />
      ) : (
        <Circle className="mt-0.5 h-4 w-4 shrink-0 text-missing" aria-label="To do" />
      )}
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className={ok ? "text-graphite" : "text-ink"}>{label}</p>
        {children}
      </div>
    </li>
  );
}

function Row({ label, value, muted, strong }: { label: string; value: string; muted?: boolean; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", strong && "border-t border-rule pt-1.5 font-semibold")}>
      <dt className={muted ? "text-graphite" : "text-ink"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function ModuleRow({
  module: m,
  money,
  onChange,
}: {
  module: EstimatedModule;
  money: (n: number) => string;
  onChange: (type: ModuleType, hours: number | undefined) => void;
}) {
  const overridden = m.overrideHours !== undefined;
  const drivers = m.contributions.map((c) => c.driver);
  return (
    <li className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-semibold text-ink">{m.title}</p>
        <p className="mt-0.5 text-[13px] text-graphite">
          {drivers.slice(0, 3).join(" · ")}
          {drivers.length > 3 && ` · +${drivers.length - 3} more`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <div className="text-right">
          <HoursStepper title={m.title} value={m.hours} onChange={(h) => onChange(m.type, h)} />
          <p className="mt-0.5 text-[12px] text-graphite">
            {overridden ? (
              <button type="button" className="text-action underline" onClick={() => onChange(m.type, undefined)}>
                Back to estimate ({formatHours(m.hoursExpected)})
              </button>
            ) : (
              `Typical ${Math.round(m.hoursLow)}–${Math.round(m.hoursHigh)} h`
            )}
          </p>
        </div>
        <p className="w-24 text-right font-semibold tabular-nums text-ink">{money(m.cost)}</p>
      </div>
    </li>
  );
}

/** A number box with − and + buttons. Keeps what you type until it's a valid number. */
function HoursStepper({ title, value, onChange }: { title: string; value: number; onChange: (hours: number) => void }) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(Math.round(value * 10) / 10));
  }, [value]);
  const step = value >= 20 ? 2 : 1;
  return (
    <div className="inline-flex items-center rounded-[var(--radius-control)] border border-rule-strong">
      <button
        type="button"
        aria-label={`Fewer hours for ${title}`}
        className="px-2 py-1.5 text-graphite hover:text-ink disabled:opacity-40"
        disabled={value <= 0}
        onClick={() => onChange(Math.max(0, value - step))}
      >
        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <input
        inputMode="decimal"
        aria-label={`Hours for ${title}`}
        className="w-12 bg-transparent py-1 text-center text-[14px] tabular-nums text-ink focus:outline-none"
        value={text}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          setText(String(Math.round(value * 10) / 10));
        }}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== "" && Number.isFinite(n) && n >= 0) onChange(n);
        }}
      />
      <span className="pr-1 text-[13px] text-graphite">h</span>
      <button
        type="button"
        aria-label={`More hours for ${title}`}
        className="px-2 py-1.5 text-graphite hover:text-ink"
        onClick={() => onChange(value + step)}
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

/** A number input that lets you clear it while typing, and only saves valid numbers. */
function NumberInput({
  value,
  onChange,
  min = 0,
  className,
  ...rest
}: { value: number; onChange: (n: number) => void; min?: number } & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "min"
>) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(value));
  }, [value]);
  return (
    <input
      inputMode="decimal"
      className={cn(inputClasses, className)}
      value={text}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        setText(String(value));
      }}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== "" && Number.isFinite(n) && n >= min) onChange(n);
      }}
      {...rest}
    />
  );
}

const squash = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The client's words, minus any that the line already says word for word. */
function extraQuotes(line: ProposalLine): string[] {
  const text = squash(line.text);
  const out: string[] = [];
  for (const q of quotesFor(line)) {
    const quote = squash(q.quote);
    if (!quote || text.includes(quote) || out.some((o) => squash(o) === quote)) continue;
    out.push(q.quote.length > 140 ? `${q.quote.slice(0, 140)}…` : q.quote);
  }
  return out.slice(0, 2);
}

function ScopeList({ title, lines, muted }: { title: string; lines: ProposalLine[]; muted?: boolean }) {
  if (lines.length === 0) return null;
  return (
    <div className="mt-3">
      <p className={cn("text-[14px] font-semibold", muted ? "text-graphite" : "text-ink")}>{title}</p>
      <ul className="mt-1 list-disc space-y-1.5 pl-5 text-[14px] marker:text-graphite">
        {lines.map((line, i) => {
          const quotes = extraQuotes(line);
          return (
            <li key={`${title}-${i}`} className={muted ? "text-graphite" : "text-ink"}>
              {line.text}
              {quotes.length > 0 && (
                <span className="block text-[13px] text-graphite">
                  They said: {quotes.map((q) => `“${q}”`).join(" · ")}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ChangeOrderRow({
  order,
  stale,
  money,
  onApprove,
  onDismiss,
  onExport,
}: {
  order: ChangeOrder;
  stale: boolean;
  money: (n: number) => string;
  onApprove: () => void;
  onDismiss: () => void;
  onExport: (kind: "md" | "print") => void;
}) {
  const sign = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");
  const statusWord = order.status === "draft" ? "Draft" : order.status === "approved" ? "Approved" : "Dismissed";
  return (
    <li className="rounded-[var(--radius-control)] border border-rule px-3 py-2.5 text-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-ink">
          CO-{order.number} · {sign(order.totalDelta)}
          {money(Math.abs(order.totalDelta))} <span className="font-normal text-graphite">· {statusWord}</span>
        </p>
        <div className="flex gap-1">
          {order.status === "draft" && (
            <>
              <Button size="sm" onClick={onApprove} disabled={stale}>
                Approve
              </Button>
              <Button size="sm" variant="quiet" onClick={onDismiss}>
                Dismiss
              </Button>
            </>
          )}
          {order.status === "approved" && (
            <>
              <Button size="sm" variant="secondary" onClick={() => onExport("print")}>
                <Printer className="h-4 w-4" aria-hidden="true" /> Print or save as PDF
              </Button>
              <Button size="sm" variant="quiet" onClick={() => onExport("md")}>
                Markdown
              </Button>
            </>
          )}
        </div>
      </div>
      {stale && <p className="mt-1 text-unclear">The brief changed after this draft. Draft it again to approve.</p>}
      <ul className="mt-1 space-y-0.5 text-graphite">
        {order.changes.map((c) => (
          <li key={c.id}>
            {c.kind === "added" ? "Added" : c.kind === "removed" ? "Removed" : "Changed"}: {c.title}
            {c.evidence[0] && <> (“{c.evidence[0].quote.slice(0, 120)}”)</>}
          </li>
        ))}
        {order.moduleDeltas
          .filter((d) => d.hoursDelta !== 0)
          .map((d) => (
            <li key={d.type}>
              {d.title}: {formatHours(d.hoursBefore)} → {formatHours(d.hoursAfter)} ({sign(d.costDelta)}
              {money(Math.abs(d.costDelta))})
            </li>
          ))}
      </ul>
    </li>
  );
}

function RatesForm({
  settings,
  problems,
  onChange,
  onDone,
  onFeedback,
}: {
  settings: ProposalSettings;
  problems: string[];
  onChange: (patch: Partial<ProposalSettings>) => void;
  onDone: () => void;
  onFeedback: Feedback;
}) {
  const milestoneTotal = settings.paymentMilestones.reduce((a, m) => a + m.percent, 0);
  const setMilestones = (paymentMilestones: PaymentMilestone[]) => onChange({ paymentMilestones });
  const currencyKnown = CURRENCIES.some((c) => c.code === settings.currency);
  const activePreset = PAYMENT_PRESETS.find(
    (p) =>
      p.milestones.length === settings.paymentMilestones.length &&
      p.milestones.every((m, i) => m.percent === settings.paymentMilestones[i]?.percent && m.label === settings.paymentMilestones[i]?.label)
  );

  return (
    <div className="space-y-5">
      {problems.length > 0 && (
        <ul className="space-y-1 rounded-[var(--radius-control)] bg-unclear-wash px-3 py-2 text-[14px] text-ink">
          {problems.map((p) => (
            <li key={p} className="flex gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-unclear" aria-hidden="true" />
              {p}
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label="Business name" placeholder={settings.businessNameIsPlaceholder} hint="Shown at the top of the proposal.">
          <input
            className={inputClasses}
            value={settings.businessNameIsPlaceholder ? "" : settings.businessName}
            placeholder={settings.businessName}
            onChange={(e) => onChange({ businessName: e.target.value, businessNameIsPlaceholder: !e.target.value.trim() })}
          />
        </Labeled>
        <Labeled label="Hourly rate" placeholder={settings.hourlyRateIsPlaceholder} hint="What you charge for an hour of work.">
          <div className="flex gap-2">
            <select
              aria-label="Currency"
              className={cn(inputClasses, "w-auto")}
              value={settings.currency}
              onChange={(e) => {
                const c = CURRENCIES.find((x) => x.code === e.target.value);
                onChange({ currency: e.target.value, ...(c ? { locale: c.locale } : {}) });
              }}
            >
              {!currencyKnown && <option value={settings.currency}>{settings.currency}</option>}
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
            <NumberInput
              aria-label="Hourly rate"
              value={settings.hourlyRate}
              onChange={(n) => onChange({ hourlyRate: n, hourlyRateIsPlaceholder: false })}
            />
          </div>
        </Labeled>
        <Labeled label="Hours a week on this project" hint="Used to work out how many weeks it takes.">
          <NumberInput value={settings.hoursPerWeek} min={1} onChange={(n) => onChange({ hoursPerWeek: n })} />
        </Labeled>
      </div>

      <fieldset>
        <legend className="text-[14px] font-semibold text-ink">
          How the client pays{" "}
          <span className={cn("font-normal", milestoneTotal === 100 ? "text-graphite" : "text-missing")}>
            ({milestoneTotal}% of 100%)
          </span>
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {PAYMENT_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              aria-pressed={activePreset === p}
              onClick={() =>
                setMilestones(p.milestones.map((m, i) => ({ ...m, id: `pm-${i + 1}` })))
              }
              className={cn(
                "rounded-full border px-3 py-1 text-[14px] transition-colors",
                activePreset === p ? "border-ink bg-ink text-paper" : "border-rule-strong text-ink hover:bg-sunk"
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <ul className="mt-2 space-y-1.5">
          {settings.paymentMilestones.map((m, i) => (
            <li key={m.id} className="flex gap-2">
              <input
                aria-label={`Payment ${i + 1}: when`}
                className={inputClasses}
                value={m.label}
                onChange={(e) => setMilestones(settings.paymentMilestones.map((x) => (x.id === m.id ? { ...x, label: e.target.value } : x)))}
              />
              <div className="flex items-center gap-1">
                <NumberInput
                  aria-label={`Payment ${i + 1}: percent`}
                  className="w-20"
                  value={m.percent}
                  onChange={(n) => setMilestones(settings.paymentMilestones.map((x) => (x.id === m.id ? { ...x, percent: Math.min(100, n) } : x)))}
                />
                <span className="text-graphite">%</span>
              </div>
              <Button
                size="sm"
                variant="quiet"
                aria-label={`Remove payment ${i + 1}`}
                onClick={() => setMilestones(settings.paymentMilestones.filter((x) => x.id !== m.id))}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="quiet"
            disabled={settings.paymentMilestones.length >= 6}
            onClick={() =>
              setMilestones([
                ...settings.paymentMilestones,
                { id: `m-${Date.now()}`, label: "Milestone", percent: Math.max(0, 100 - milestoneTotal) },
              ])
            }
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Add payment
          </Button>
        </div>
        <label className="mt-2 flex items-start gap-2 text-[14px]">
          <input
            type="checkbox"
            className="mt-1"
            checked={settings.paymentTermsReviewed}
            onChange={(e) => onChange({ paymentTermsReviewed: e.target.checked })}
          />
          <span>These payment terms are right for this client</span>
        </label>
      </fieldset>

      <details className="group rounded-[var(--radius-control)] border border-rule">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-[14px]">
          <span>
            <span className="font-semibold text-ink">More options</span>
            <span className="text-graphite"> · extras, tax, contact details, branding</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-graphite transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="grid gap-4 border-t border-rule p-3 sm:grid-cols-2">
          <Labeled label="Project management (%)" hint="Added on top of build hours.">
            <NumberInput value={settings.projectManagementPercent} onChange={(n) => onChange({ projectManagementPercent: n })} />
          </Labeled>
          <Labeled label="Testing (%)" hint="Added on top of build hours.">
            <NumberInput value={settings.qaPercent} onChange={(n) => onChange({ qaPercent: n })} />
          </Labeled>
          <Labeled label="Contingency (%)" hint="A buffer on the price for surprises.">
            <NumberInput value={settings.contingencyPercent} onChange={(n) => onChange({ contingencyPercent: n })} />
          </Labeled>
          <Labeled label="Launch and handover (hours)">
            <NumberInput value={settings.launchHours} onChange={(n) => onChange({ launchHours: n })} />
          </Labeled>
          <Labeled label="Tax" hint="Leave at 0 if you don't charge tax.">
            <div className="flex gap-2">
              <input aria-label="Tax name" className={cn(inputClasses, "w-28")} value={settings.taxLabel} onChange={(e) => onChange({ taxLabel: e.target.value })} />
              <NumberInput aria-label="Tax percent" className="w-20" value={settings.taxPercent} onChange={(n) => onChange({ taxPercent: n })} />
              <span className="self-center text-graphite">%</span>
            </div>
          </Labeled>
          <Labeled label="Quote valid for / invoices due in (days)">
            <div className="flex gap-2">
              <NumberInput aria-label="Quote valid for (days)" className="w-20" min={1} value={settings.validityDays} onChange={(n) => onChange({ validityDays: n })} />
              <NumberInput aria-label="Invoices due in (days)" className="w-20" value={settings.paymentDueDays} onChange={(n) => onChange({ paymentDueDays: n })} />
            </div>
          </Labeled>
          <Labeled label="Contact email">
            <input type="email" className={inputClasses} value={settings.contactEmail} onChange={(e) => onChange({ contactEmail: e.target.value })} />
          </Labeled>
          <Labeled label="Contact phone">
            <input className={inputClasses} value={settings.contactPhone} onChange={(e) => onChange({ contactPhone: e.target.value })} />
          </Labeled>
          <Labeled label="Tagline">
            <input className={inputClasses} value={settings.tagline} onChange={(e) => onChange({ tagline: e.target.value })} />
          </Labeled>
          <Labeled label="Accent colour">
            <input
              type="color"
              className="h-10 w-16 rounded border border-rule-strong"
              value={settings.accentColor}
              onChange={(e) => onChange({ accentColor: e.target.value })}
            />
          </Labeled>
          <Labeled label="Always excluded (one per line)" className="sm:col-span-2">
            <textarea
              className={cn(inputClasses, "min-h-[80px]")}
              value={settings.standardExclusions.join("\n")}
              onChange={(e) => onChange({ standardExclusions: e.target.value.split("\n") })}
            />
          </Labeled>
          <label className="flex items-start gap-2 text-[14px] sm:col-span-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={settings.showHoursToClient}
              onChange={(e) => onChange({ showHoursToClient: e.target.checked })}
            />
            <span>Show hours next to each part in the client copy</span>
          </label>
        </div>
      </details>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onDone}>
          Done
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            saveDefaultSettings({ ...settings, standardExclusions: settings.standardExclusions.filter((x) => x.trim()) });
            onFeedback("success", "Saved. New proposals on this device will start with these.");
          }}
        >
          Use for all new proposals
        </Button>
      </div>
    </div>
  );
}

function Labeled({
  label,
  placeholder,
  hint,
  className,
  children,
}: {
  label: string;
  placeholder?: boolean;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={cn("block text-[14px]", className)}>
      <span className="mb-1 flex items-center gap-2 font-semibold text-ink">
        {label}
        {placeholder && (
          <span className="rounded-full bg-unclear-wash px-2 py-0.5 text-[12px] font-semibold text-unclear">Placeholder</span>
        )}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-graphite">{hint}</span>}
    </label>
  );
}
