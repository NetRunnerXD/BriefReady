import type { WorkspaceProject } from "@/types/project";
import type {
  BudgetCheck,
  EstimatedModule,
  ModuleType,
  PaymentScheduleLine,
  ProposalDocumentParts,
  ProposalLine,
  ProposalSettings,
  ProposalState,
  ProposalVersion,
  ScopeEvidence,
  ScopeItem,
  TimelinePlan,
} from "@/types/proposal";
import { collectScope, scopeFingerprint } from "./scope";
import { estimateScope, moduleTest, stripNegated } from "./estimator";
import { normalizeSettings, settingsBlockers } from "./settings";
import { clientAttentionCount } from "@/lib/projects/client-review";

function newId(prefix: string, now: Date): string {
  const c = typeof globalThis.crypto === "object" ? globalThis.crypto : undefined;
  return c && typeof c.randomUUID === "function" ? c.randomUUID() : `${prefix}-${now.getTime()}`;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function createProposalState(settings?: Partial<ProposalSettings>): ProposalState {
  return { settings: normalizeSettings(settings), versions: [], changeOrders: [], overrides: {} };
}

// ---------- Budget ----------

const UNIT: Record<string, number> = {
  k: 1e3, thousand: 1e3, l: 1e5, lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5,
  cr: 1e7, crore: 1e7, crores: 1e7, m: 1e6, mn: 1e6, million: 1e6,
};

export function detectCurrency(text: string): string | null {
  if (/₹|\brs\.?\s*\d|\binr\b|\brupees?\b|\blakh|\bcrore/i.test(text)) return "INR";
  if (/\$|\busd\b|\bdollars?\b/i.test(text)) return "USD";
  if (/€|\beur\b|\beuros?\b/i.test(text)) return "EUR";
  if (/£|\bgbp\b|\bpounds?\b/i.test(text)) return "GBP";
  return null;
}

/** "₹8 to 10 lakh" → 800000–1000000; "$20k" → 20000; "Rs 5,00,000" → 500000. */
export function parseBudget(text: string): { min?: number; max?: number; currency: string | null } {
  const currency = detectCurrency(text);
  const tokens: Array<{ value: number; unit?: string }> = [];
  const re = /(\d+(?:[.,]\d+)*)\s*(lakhs?|lacs?|crores?|cr|thousand|million|mn|k|l|m)?\b/gi;
  for (const m of text.matchAll(re)) {
    const raw = m[1].replace(/,/g, "");
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    const unit = m[2]?.toLowerCase();
    // Years and tiny numbers without a unit are not amounts.
    if (!unit && (value < 100 || (value >= 1900 && value <= 2100 && !/[.,]/.test(m[1])))) {
      tokens.push({ value, unit: undefined });
      continue;
    }
    tokens.push({ value, unit });
  }
  // A unit after the second number of a range applies to the first ("8 to 10 lakh").
  const amounts: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    let unit = t.unit;
    if (!unit && tokens[i + 1]?.unit && t.value < 100) unit = tokens[i + 1].unit;
    if (!unit && t.value < 100) continue;
    if (!unit && t.value >= 1900 && t.value <= 2100) continue;
    amounts.push(t.value * (unit ? UNIT[unit] ?? 1 : 1));
  }
  if (amounts.length === 0) return { currency };
  if (amounts.length === 1) return { max: amounts[0], currency };
  const sorted = [...amounts].sort((a, b) => a - b);
  return { min: sorted[0], max: sorted[sorted.length - 1], currency };
}

function budgetCheck(scope: ScopeItem[], total: number, settings: ProposalSettings): BudgetCheck | undefined {
  const items = scope.filter((s) => s.role === "budget");
  if (items.length === 0) return undefined;
  // The latest statement wins: answers come after the request.
  const item = items[items.length - 1];
  const parsed = parseBudget(item.text);
  const sameCurrency = !parsed.currency || parsed.currency === settings.currency;
  let status: BudgetCheck["status"] = "unknown";
  if (sameCurrency && parsed.max !== undefined) {
    status = total > parsed.max ? "over" : "within";
  }
  return {
    text: item.text,
    evidence: item.evidence,
    ...(sameCurrency && parsed.min !== undefined ? { min: parsed.min } : {}),
    ...(sameCurrency && parsed.max !== undefined ? { max: parsed.max } : {}),
    status,
  };
}

// ---------- Timeline ----------

const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

/** Dates the client wrote, latest first. Understands "15 March 2027", "March 15, 2027" and 2027-03-15. */
export function parseDates(text: string): Date[] {
  const found: Date[] = [];
  const patterns = [
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS})\\.?,?\\s+(\\d{4})\\b`, "gi"),
    new RegExp(`\\b(${MONTHS})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi"),
  ];
  for (const m of text.matchAll(patterns[0])) {
    const d = new Date(`${m[2]} ${m[1]}, ${m[3]} UTC`);
    if (!Number.isNaN(d.getTime())) found.push(d);
  }
  for (const m of text.matchAll(patterns[1])) {
    const d = new Date(`${m[1]} ${m[2]}, ${m[3]} UTC`);
    if (!Number.isNaN(d.getTime())) found.push(d);
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) found.push(d);
  }
  return found.sort((a, b) => b.getTime() - a.getTime());
}

/** "in 8 weeks", "within 3 months". */
function parseRelativeWeeks(text: string): number | null {
  const m = text.match(/\b(?:in|within|about|around)\s+(\d{1,3})\s+(weeks?|months?)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  return /month/i.test(m[2]) ? Math.round(n * 4.35) : n;
}

function weeksFor(hours: number, perWeek: number): number {
  return hours > 0 ? Math.max(1, Math.ceil(hours / perWeek)) : 0;
}

export function planTimeline(
  modules: EstimatedModule[],
  scope: ScopeItem[],
  settings: ProposalSettings,
  now: Date
): TimelinePlan {
  const hoursOf = (types: ModuleType[]) => modules.filter((m) => types.includes(m.type)).reduce((a, m) => a + m.hours, 0);
  const designTypes: ModuleType[] = ["design"];
  const launchTypes: ModuleType[] = ["qa", "launch", "hosting"];
  const buildTypes = modules
    .filter((m) => m.basis === "client_scope" && !designTypes.includes(m.type) && !launchTypes.includes(m.type))
    .map((m) => m.type);
  const pm = hoursOf(["project_management"]);
  const raw = [
    { id: "phase-design", title: "Discovery and design", types: designTypes },
    { id: "phase-build", title: "Build", types: buildTypes },
    { id: "phase-launch", title: "Testing and launch", types: launchTypes },
  ].map((p) => ({ ...p, hours: hoursOf(p.types) }));
  const base = raw.reduce((a, p) => a + p.hours, 0);
  let start = 1;
  const phases = raw
    .filter((p) => p.hours > 0)
    .map((p) => {
      const withPm = p.hours + (base > 0 ? (pm * p.hours) / base : 0);
      const weeks = weeksFor(withPm, settings.hoursPerWeek);
      const phase = { id: p.id, title: p.title, weeks, startWeek: start, moduleTypes: p.types };
      start += weeks;
      return phase;
    });
  const totalWeeks = phases.reduce((a, p) => a + p.weeks, 0);

  const deadlineItems = scope.filter((s) => s.role === "deadline");
  let clientDeadline: TimelinePlan["clientDeadline"];
  let fit: TimelinePlan["fit"] = "unknown";
  if (deadlineItems.length > 0) {
    const item = deadlineItems[deadlineItems.length - 1];
    const latest = parseDates(item.text)[0];
    const relative = parseRelativeWeeks(item.text);
    const weeksAvailable = latest
      ? Math.floor((latest.getTime() - now.getTime()) / WEEK_MS)
      : relative ?? undefined;
    clientDeadline = { text: item.text, evidence: item.evidence, ...(weeksAvailable !== undefined ? { weeksAvailable } : {}) };
    if (weeksAvailable !== undefined && totalWeeks > 0) {
      fit = totalWeeks > weeksAvailable ? "over" : totalWeeks > weeksAvailable * 0.8 ? "tight" : "fits";
    }
  }
  return { totalWeeks, phases, ...(clientDeadline ? { clientDeadline } : {}), fit };
}

// ---------- Payments ----------

export function paymentSchedule(total: number, settings: ProposalSettings): PaymentScheduleLine[] {
  const lines = settings.paymentMilestones.map((m) => ({
    id: m.id,
    label: m.label,
    percent: m.percent,
    amount: Math.round((total * m.percent) / 100),
  }));
  // The last milestone takes the rounding difference so the lines add up to the total.
  const sumPercent = lines.reduce((a, l) => a + l.percent, 0);
  if (lines.length > 0 && Math.abs(sumPercent - 100) < 0.001) {
    const diff = total - lines.reduce((a, l) => a + l.amount, 0);
    lines[lines.length - 1] = { ...lines[lines.length - 1], amount: lines[lines.length - 1].amount + diff };
  }
  return lines;
}

// ---------- Document parts ----------

function clientWords(item: ScopeItem): string {
  const answer = item.evidence.find((e) => e.kind === "client_answer");
  if (answer) return answer.quote;
  const req = item.evidence.find((e) => e.kind === "request" && e.verified);
  return req ? req.quote : item.text;
}

/** Acronyms that stay in capitals when a title is put in sentence case. */
const KEEP_UPPER = /^(SEO|CMS|UI|UX|API|CRM|ERP|SMS|PDF|FAQ|AI|iOS|SSL|GDPR|WCAG|AR|VR|B2B|B2C)$/i;

/** "Lead Generation Features" → "Lead generation features". Plain text reads easier than Title Case. */
export function sentenceCase(title: string): string {
  const words = title.replace(/\s+/g, " ").trim().split(" ");
  return words
    .map((w, i) => {
      if (KEEP_UPPER.test(w)) return w.toUpperCase() === "IOS" ? "iOS" : w.toUpperCase();
      if (i === 0) return w.charAt(0).toUpperCase() + w.slice(1);
      // Leave mixed-case names such as WordPress or Shopify alone.
      return /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w;
    })
    .join(" ");
}

const STOP = new Set(
  "what which when where your this that with have need needs would could should there does will want like them from about into more than they their please specific then also".split(" ")
);

function keyWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 3 && !STOP.has(w))
      .map((w) => w.slice(0, 5))
  );
}

/** True when two questions ask much the same thing, so the client only sees one. */
export function similarQuestion(a: string, b: string): boolean {
  const x = keyWords(a);
  const y = keyWords(b);
  if (x.size === 0 || y.size === 0) return false;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / Math.min(x.size, y.size) >= 0.6;
}

function listInWords(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function lineFor(item: ScopeItem, prefix = ""): ProposalLine {
  const title = sentenceCase(item.title);
  const words = clientWords(item).replace(/\s+/g, " ").trim();
  const text = words && words.toLowerCase() !== title.toLowerCase() ? `${prefix}${title}: ${words}` : `${prefix}${title}`;
  return { text, scopeItemIds: [item.id], evidence: item.evidence };
}

/** Sentences and "…, and …" clauses of the client's words. */
export function splitClauses(text: string): string[] {
  return text
    .split(/(?<=[.!?;])\s+|,\s+and\s+/)
    .map((c) => c.trim().replace(/,$/, ""))
    .filter(Boolean);
}

function capitalize(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function joinClauses(clauses: string[]): string {
  let out = "";
  for (const c of clauses) {
    const startsSentence = out === "" || /[.!?]$/.test(out);
    out += (out ? " " : "") + (startsSentence ? capitalize(c) : c);
  }
  return /[.!?]$/.test(out) ? out : `${out.replace(/[;,]$/, "")}.`;
}

/**
 * A scope line in the client's own words, cut to the part that belongs to this module, so one long
 * answer doesn't repeat in full under every module it touches. When the same item already appeared
 * under an earlier module, only the matching parts of a list are kept ("blog", "the portal login page").
 */
function scopeLineFor(item: ScopeItem, test: RegExp | undefined, repeat: boolean): ProposalLine {
  const hasAnswer = item.evidence.some((e) => e.kind === "client_answer");
  const words = clientWords(item).replace(/\s+/g, " ").trim();
  if (!hasAnswer && words.split(/\s+/).length < 4) return lineFor(item);
  const clauses = splitClauses(words);
  const matching = test ? clauses.filter((c) => test.test(stripNegated(c))) : [];
  let chosen = matching.length > 0 ? matching : clauses;
  if (repeat && test) {
    const parts = chosen
      .flatMap((c) => c.replace(/[.;]$/, "").split(/:\s+|,\s+|\s+and\s+/))
      .map((p) => p.trim())
      .filter((p) => p && test.test(p));
    if (parts.length > 0) chosen = [parts.join(", ")];
  }
  const text = joinClauses(chosen);
  // "Our website looks really outdated" is a reason, not a request. Name the work instead, and
  // keep their words as the evidence underneath.
  if (!hasAnswer && !looksLikeRequest(text)) {
    return { text: `${sentenceCase(item.title)}.`, scopeItemIds: [item.id], evidence: item.evidence };
  }
  return { text, scopeItemIds: [item.id], evidence: item.evidence };
}

const REQUEST_WORDS =
  /\b(need|needs|want|wants|would like|'d like|like to|should|must|can you|could you|please|add|build|create|make|include|integrate|allow|let|show|support|set up|move|migrate|redesign|update|replace|launch|sell|book|pay|order|track|log ?in|sign ?up|upload|download|send|manage|display|list|connect|have)\b/i;

/** True when a sentence asks for something rather than describing how things are. */
export function looksLikeRequest(text: string): boolean {
  return REQUEST_WORDS.test(text);
}

function buildParts(
  project: WorkspaceProject,
  scope: ScopeItem[],
  priced: ScopeItem[],
  modules: EstimatedModule[],
  settings: ProposalSettings
): ProposalDocumentParts {
  const byId = new Map(priced.map((s) => [s.id, s]));
  const shown = new Set<string>();
  const scopeSections = modules
    .filter((m) => m.basis === "client_scope")
    .map((m) => {
      const seen = new Set<string>();
      const lines: ProposalLine[] = [];
      for (const c of m.contributions) {
        const item = byId.get(c.scopeItemId);
        if (!item || seen.has(item.id)) continue;
        seen.add(item.id);
        lines.push(scopeLineFor(item, moduleTest(m.type), shown.has(item.id)));
        shown.add(item.id);
      }
      return { moduleType: m.type, title: m.title, lines };
    });

  const exclusions: ProposalLine[] = [];
  for (const item of scope.filter((s) => s.role === "excluded")) exclusions.push(lineFor(item, "Not included: "));
  const analysis = project.analysis;
  const termCategories = new Set(["Budget", "Deadline and milestones", "Acceptance criteria"]);
  // One line for everything the client hasn't confirmed, instead of one line each.
  const unconfirmed: string[] = [];
  for (const r of analysis?.requirements ?? []) {
    if (r.status === "confirmed" || termCategories.has(r.category)) continue;
    const name = sentenceCase(r.title).toLowerCase();
    if (name && !unconfirmed.includes(name)) unconfirmed.push(name);
  }
  if (unconfirmed.length > 0) {
    exclusions.push({
      text: `Anything you haven't confirmed yet, such as ${listInWords(unconfirmed)}. We can add these once you tell us what you need.`,
      scopeItemIds: [],
      evidence: [],
    });
  }
  for (const x of settings.standardExclusions) {
    if (x.trim()) exclusions.push({ text: x.trim(), scopeItemIds: [], evidence: [] });
  }

  const assumptions: ProposalLine[] = [];
  for (const item of scope.filter((s) => s.role === "client_responsibility")) assumptions.push(lineFor(item, "You provide: "));
  const openQuestions: ProposalLine[] = [];
  for (const q of analysis?.clarificationQuestions ?? []) {
    const status = project.questionStates[q.id]?.status ?? "open";
    if (status !== "open" && status !== "deferred") continue;
    const text = q.question.trim();
    if (!text || openQuestions.some((o) => similarQuestion(o.text, text))) continue;
    openQuestions.push({ text, scopeItemIds: [], evidence: [] });
  }
  if (openQuestions.length > 0) {
    assumptions.push({
      text: "The price covers only the scope above. Your answers to the open questions may change it, and we'll update the quote if they do.",
      scopeItemIds: [],
      evidence: [],
    });
  }

  const acceptance = scope.filter((s) => s.role === "acceptance").map((s) => lineFor(s));
  const heldBack = scope.filter((s) => s.role === "build" && !s.hasClientQuote).map((s) => lineFor(s));

  return { scope: scopeSections, exclusions, assumptions, acceptance, heldBack, openQuestions };
}

// ---------- Versions ----------

export function isBriefConfirmed(project: WorkspaceProject, state?: ProposalState): boolean {
  return project.status === "approved" || Boolean(state?.briefConfirmedOutside);
}

/** Builds a new draft version from the project's current confirmed scope. */
export function buildProposalVersion(
  project: WorkspaceProject,
  state: ProposalState,
  now: Date = new Date(),
  id: string = newId("pv", now)
): ProposalVersion {
  const settings = normalizeSettings(state.settings);
  const scope = collectScope(project);
  // Evidence first: only build items with a client quote are priced.
  const priced = scope.filter((s) => s.role !== "build" || s.hasClientQuote);
  const { modules, totals } = estimateScope(priced, settings, state.overrides ?? {});
  const timeline = planTimeline(modules, scope, settings, now);
  const budget = budgetCheck(scope, totals.total, settings);
  return {
    id,
    number: (state.versions.reduce((a, v) => Math.max(a, v.number), 0) || 0) + 1,
    createdAt: now.toISOString(),
    status: "draft",
    settings,
    scope,
    scopeFingerprint: scopeFingerprint(scope),
    modules,
    totals,
    timeline,
    ...(budget ? { budgetCheck: budget } : {}),
    payments: paymentSchedule(totals.total, settings),
    parts: buildParts(project, scope, priced, modules, settings),
    preliminary: !isBriefConfirmed(project, state),
  };
}

/** The newest version, and the newest approved one (the baseline for change orders). */
export function latestVersion(state: ProposalState | undefined): ProposalVersion | undefined {
  return state?.versions.reduce<ProposalVersion | undefined>((a, v) => (!a || v.number > a.number ? v : a), undefined);
}

export function approvedBaseline(state: ProposalState | undefined): ProposalVersion | undefined {
  return state?.versions
    .filter((v) => v.status === "approved")
    .reduce<ProposalVersion | undefined>((a, v) => (!a || v.number > a.number ? v : a), undefined);
}

export function isVersionStale(version: ProposalVersion, project: WorkspaceProject): boolean {
  return version.scopeFingerprint !== scopeFingerprint(collectScope(project));
}

export interface Readiness {
  /** Must be fixed before the proposal can be approved for the client. */
  blockers: string[];
  /** Worth a look, but don't stop approval. */
  warnings: string[];
}

export function proposalReadiness(project: WorkspaceProject, state: ProposalState, version: ProposalVersion): Readiness {
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (!isBriefConfirmed(project, state)) {
    blockers.push("The client hasn't approved the brief yet. Share it for sign-off, or tick that they confirmed it another way.");
  }
  blockers.push(...settingsBlockers(version.settings));
  if (version.modules.filter((m) => m.basis === "client_scope").length === 0) {
    blockers.push("There's nothing confirmed to price yet. Confirm requirements or apply client answers first.");
  }
  if (isVersionStale(version, project)) {
    blockers.push("The brief changed after this estimate was built. Rebuild it.");
  }
  const openContradictions = project.contradictions.filter((c) => c.resolutionStatus === "open").length;
  if (openContradictions > 0) {
    blockers.push(`${openContradictions} contradiction${openContradictions === 1 ? " is" : "s are"} still open in the brief.`);
  }
  const attention = clientAttentionCount(project);
  if (attention > 0) blockers.push(`The client asked for ${attention === 1 ? "a change" : `${attention} changes`} that you haven't handled.`);

  if (version.parts.heldBack.length > 0) {
    warnings.push(
      `${version.parts.heldBack.length} item${version.parts.heldBack.length === 1 ? " has" : "s have"} no client quote, so ${version.parts.heldBack.length === 1 ? "it's" : "they're"} left out of the price and the proposal.`
    );
  }
  const pending = Object.values(project.questionStates).filter((s) => s.status === "answered" && s.proposedUpdate?.status === "pending").length;
  if (pending > 0) warnings.push(`${pending} client answer${pending === 1 ? " is" : "s are"} waiting for you to apply or dismiss, and aren't priced.`);
  const unmentioned = (project.analysis?.impliedNeeds ?? []).filter((n) => !(project.handledNeedIds ?? []).includes(n.id));
  if (unmentioned.length > 0) {
    warnings.push(
      `The client didn't mention ${unmentioned.map((n) => n.title.toLowerCase()).join(", ")}. They aren't priced; add them to the brief or say so in the exclusions.`
    );
  }
  if (version.modules.some((m) => m.type === "other")) warnings.push("Some work didn't match a known module. Check the hours on \"Other requested work\".");
  if (version.budgetCheck?.status === "over") warnings.push("The total is above the budget the client gave.");
  if (version.timeline.fit === "over") warnings.push("The timeline runs past the client's date.");
  else if (version.timeline.fit === "tight") warnings.push("The timeline is tight against the client's date.");
  return { blockers, warnings };
}

/** Marks a version approved for the client. Returns the reasons if it can't be. */
export function approveVersion(
  project: WorkspaceProject,
  state: ProposalState,
  versionId: string,
  now: Date = new Date()
): { ok: true; state: ProposalState } | { ok: false; blockers: string[] } {
  const version = state.versions.find((v) => v.id === versionId);
  if (!version) return { ok: false, blockers: ["That proposal version no longer exists."] };
  const { blockers } = proposalReadiness(project, state, version);
  if (blockers.length > 0) return { ok: false, blockers };
  return {
    ok: true,
    state: {
      ...state,
      versions: state.versions.map((v) => (v.id === versionId ? { ...v, status: "approved", approvedAt: now.toISOString(), preliminary: false } : v)),
    },
  };
}

/** Every quote behind a line, for showing the evidence next to it. */
export function quotesFor(line: ProposalLine): ScopeEvidence[] {
  return line.evidence.filter((e) => e.verified);
}
