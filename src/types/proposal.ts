/**
 * Proposal and estimation engine types.
 *
 * Everything priced in a proposal traces back to a scope item, and every scope item carries the
 * client's own words (a quote from the request or from a client answer). Lines without a client
 * quote are kept out of the client copy.
 */

/** A payment milestone, as a share of the total. */
export interface PaymentMilestone {
  id: string;
  label: string;
  percent: number;
}

/** Pricing, branding and terms the user controls. Placeholder flags clear when the user edits a value. */
export interface ProposalSettings {
  /** Business name shown on the proposal. */
  businessName: string;
  businessNameIsPlaceholder: boolean;
  contactEmail: string;
  contactPhone: string;
  /** Hex colour used for headings and rules in the printed proposal. */
  accentColor: string;
  /** Short line under the business name, e.g. what you do. */
  tagline: string;

  /** ISO 4217 code, e.g. INR, USD, EUR. */
  currency: string;
  /** Locale used to format money and dates, e.g. en-IN. */
  locale: string;
  hourlyRate: number;
  hourlyRateIsPlaceholder: boolean;

  /** Added on top of the estimate for unknowns, in percent. */
  contingencyPercent: number;
  /** Project management and client communication, as a percent of build hours. */
  projectManagementPercent: number;
  /** Testing and fixes, as a percent of build hours. */
  qaPercent: number;
  /** Fixed hours for launch and handover when there is anything to build. */
  launchHours: number;

  taxLabel: string;
  /** 0 when you don't charge tax. */
  taxPercent: number;

  /** Hours you can put into this project per week, used for the timeline. */
  hoursPerWeek: number;

  /** Show hours next to each module in the client copy. */
  showHoursToClient: boolean;

  paymentMilestones: PaymentMilestone[];
  /** Days the client has to pay each invoice. */
  paymentDueDays: number;
  /** Days the quote stays valid. */
  validityDays: number;
  /** The user has looked at the payment terms (they start as placeholders). */
  paymentTermsReviewed: boolean;

  /** Standard exclusions added to every proposal. */
  standardExclusions: string[];
}

export type EvidenceKind = "request" | "client_answer" | "user";

/** The client's words behind a scope item. */
export interface ScopeEvidence {
  kind: EvidenceKind;
  quote: string;
  /** The quote was found in its source (the request text or the recorded client answer). */
  verified: boolean;
  /** For answers: typed by the client on the review link, or recorded by the user (e.g. from a call). */
  recordedBy?: "client" | "user";
  /** The question the client was answering, for client answers. */
  questionId?: string;
  question?: string;
  requirementId?: string;
}

/** What a scope item is used for in the proposal. */
export type ScopeRole =
  /** Priced work. */
  | "build"
  /** Deadline or milestone, used for the timeline. */
  | "deadline"
  /** A budget the client stated, used only for the internal budget check. */
  | "budget"
  /** How the client will judge the work. */
  | "acceptance"
  /** Something the client said they will provide or do. */
  | "client_responsibility"
  /** Something the client said is not needed. */
  | "excluded";

/** One confirmed thing the client asked for, with its evidence. */
export interface ScopeItem {
  /** Stable id: the requirement id, `answer:<questionId>` or `brief:<itemId>`. */
  id: string;
  title: string;
  text: string;
  role: ScopeRole;
  evidence: ScopeEvidence[];
  /** True when at least one quote is from the client and verified in its source. */
  hasClientQuote: boolean;
}

export type ModuleType =
  | "design"
  | "pages"
  | "portal"
  | "leads"
  | "crm_integration"
  | "payments"
  | "integration"
  | "cms"
  | "migration"
  | "multilingual"
  | "search"
  | "seo"
  | "accessibility"
  | "performance"
  | "analytics"
  | "copywriting"
  | "hosting"
  | "mobile_app"
  | "admin"
  | "other"
  /** Delivery overheads, computed from your settings, not from client words. */
  | "project_management"
  | "qa"
  | "launch";

/** How a scope item adds to a module's hours. */
export interface ModuleContribution {
  scopeItemId: string;
  hours: number;
  /** Why these hours, in plain words. */
  driver: string;
  /** 0.15 for specific, verified client words; up to 0.4 for vague or unverified ones. */
  uncertainty: number;
}

export interface EstimatedModule {
  type: ModuleType;
  title: string;
  /** "client_scope" for priced client asks, "delivery_overhead" for PM, QA and launch. */
  basis: "client_scope" | "delivery_overhead";
  contributions: ModuleContribution[];
  hoursLow: number;
  hoursExpected: number;
  hoursHigh: number;
  /** Hours the user typed in place of the estimate. */
  overrideHours?: number;
  /** Hours used for pricing: the override when set, otherwise the expected hours. */
  hours: number;
  cost: number;
}

export interface EstimateTotals {
  buildHours: number;
  overheadHours: number;
  hours: number;
  hoursLow: number;
  hoursHigh: number;
  subtotal: number;
  contingency: number;
  tax: number;
  total: number;
}

export interface TimelinePhase {
  id: string;
  title: string;
  weeks: number;
  startWeek: number;
  moduleTypes: ModuleType[];
}

export interface TimelinePlan {
  totalWeeks: number;
  phases: TimelinePhase[];
  /** What the client said about dates, with its evidence. */
  clientDeadline?: { text: string; evidence: ScopeEvidence[]; weeksAvailable?: number };
  /** fits | tight (within 20%) | over | unknown */
  fit: "fits" | "tight" | "over" | "unknown";
}

export interface BudgetCheck {
  /** The client's words about budget. */
  text: string;
  evidence: ScopeEvidence[];
  min?: number;
  max?: number;
  status: "within" | "over" | "under_min" | "unknown";
}

export interface PaymentScheduleLine {
  id: string;
  label: string;
  percent: number;
  amount: number;
}

export interface ProposalLine {
  text: string;
  /** Scope items behind the line. Empty for your standard terms. */
  scopeItemIds: string[];
  evidence: ScopeEvidence[];
}

export interface ProposalDocumentParts {
  scope: Array<{ moduleType: ModuleType; title: string; lines: ProposalLine[] }>;
  exclusions: ProposalLine[];
  assumptions: ProposalLine[];
  acceptance: ProposalLine[];
  /** Asks that can't go to the client yet because there's no client quote behind them. */
  heldBack: ProposalLine[];
  /** Open questions for the client, merged so each is asked once. Missing on versions saved before it existed. */
  openQuestions?: ProposalLine[];
}

export type ProposalVersionStatus = "draft" | "approved";

export interface ProposalVersion {
  id: string;
  number: number;
  createdAt: string;
  status: ProposalVersionStatus;
  approvedAt?: string;
  /** Settings at the time the version was built, so later edits don't change a quote already given. */
  settings: ProposalSettings;
  /** The scope the estimate was built from; the baseline for change orders. */
  scope: ScopeItem[];
  scopeFingerprint: string;
  modules: EstimatedModule[];
  totals: EstimateTotals;
  timeline: TimelinePlan;
  budgetCheck?: BudgetCheck;
  payments: PaymentScheduleLine[];
  parts: ProposalDocumentParts;
  /** True when the estimate was built before the client signed off the brief. */
  preliminary: boolean;
  /** Optional AI suggestions per module, never applied without the user. */
  aiSuggestions?: AiModuleSuggestion[];
}

export interface AiModuleSuggestion {
  moduleType: ModuleType;
  suggestedHours: number;
  reason: string;
  /** Set once the user accepts or dismisses it. */
  status: "pending" | "accepted" | "dismissed";
}

export type ScopeChangeKind = "added" | "removed" | "modified";

export interface ScopeChange {
  id: string;
  kind: ScopeChangeKind;
  scopeItemId: string;
  title: string;
  before?: string;
  after?: string;
  /** The client's words behind the change (for added and modified items). */
  evidence: ScopeEvidence[];
  hasClientQuote: boolean;
}

export interface ModuleDelta {
  type: ModuleType;
  title: string;
  hoursBefore: number;
  hoursAfter: number;
  hoursDelta: number;
  costDelta: number;
}

export type ChangeOrderStatus = "draft" | "approved" | "dismissed";

export interface ChangeOrder {
  id: string;
  /** CO-1, CO-2, … */
  number: number;
  createdAt: string;
  status: ChangeOrderStatus;
  decidedAt?: string;
  /** The approved proposal version this change order amends. */
  baselineVersionId: string;
  baselineFingerprint: string;
  changes: ScopeChange[];
  moduleDeltas: ModuleDelta[];
  hoursDelta: number;
  /** Before contingency and tax. */
  subtotalDelta: number;
  contingencyDelta: number;
  taxDelta: number;
  totalDelta: number;
  weeksDelta: number;
  /** Scope after this change order, the baseline for the next one once approved. */
  scopeAfter: ScopeItem[];
  scopeAfterFingerprint: string;
  /** Module hours after this change order, so overrides carry forward. */
  modulesAfter: EstimatedModule[];
  /** Changes left out because there is no client quote behind them yet. */
  heldBack: ScopeChange[];
}

export interface ProposalState {
  settings: ProposalSettings;
  versions: ProposalVersion[];
  changeOrders: ChangeOrder[];
  /** The user confirmed the brief with the client outside BriefReady (call, email). */
  briefConfirmedOutside?: boolean;
  /** Module hours the user typed, kept across rebuilds. */
  overrides?: Partial<Record<ModuleType, number>>;
}
