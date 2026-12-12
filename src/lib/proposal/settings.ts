import type { PaymentMilestone, ProposalSettings } from "@/types/proposal";

/**
 * Placeholder defaults. The rate, business name and payment terms are marked as placeholders and
 * a proposal can't be approved for the client until the user has set them.
 */
export const DEFAULT_PROPOSAL_SETTINGS: ProposalSettings = {
  businessName: "Your business name",
  businessNameIsPlaceholder: true,
  contactEmail: "",
  contactPhone: "",
  accentColor: "#2563eb",
  tagline: "",

  currency: "INR",
  locale: "en-IN",
  hourlyRate: 1500,
  hourlyRateIsPlaceholder: true,

  contingencyPercent: 10,
  projectManagementPercent: 10,
  qaPercent: 15,
  launchHours: 6,

  taxLabel: "GST",
  taxPercent: 0,

  hoursPerWeek: 30,
  showHoursToClient: true,

  paymentMilestones: [
    { id: "pm-1", label: "On signing", percent: 40 },
    { id: "pm-2", label: "On design approval", percent: 30 },
    { id: "pm-3", label: "On launch", percent: 30 },
  ],
  paymentDueDays: 7,
  validityDays: 30,
  paymentTermsReviewed: false,

  standardExclusions: [
    "Third-party fees such as hosting, domains, licences and paid plugins, unless listed in scope.",
    "Ongoing maintenance and support after launch, which can be quoted separately.",
    "Work not listed in the scope above. Changes are quoted as change orders.",
  ],
};

export const PROPOSAL_SETTINGS_STORAGE_KEY = "briefready_proposal_settings_v1";

const CURRENCY_RE = /^[A-Z]{3}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function str(value: unknown, fallback: string, max = 200): string {
  return typeof value === "string" ? value.slice(0, max) : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function supportedCurrency(code: string): boolean {
  if (!CURRENCY_RE.test(code)) return false;
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  if (supported) return supported("currency").includes(code);
  try {
    new Intl.NumberFormat("en", { style: "currency", currency: code });
    return true;
  } catch {
    return false;
  }
}

function supportedLocale(locale: string): boolean {
  try {
    return Intl.NumberFormat.supportedLocalesOf([locale]).length > 0;
  } catch {
    return false;
  }
}

/** Fills gaps and clamps values, so stored or imported settings can't break pricing. */
export function normalizeSettings(input: Partial<ProposalSettings> | null | undefined): ProposalSettings {
  const d = DEFAULT_PROPOSAL_SETTINGS;
  const s = input ?? {};
  const currency = str(s.currency, d.currency, 3).toUpperCase();
  const locale = str(s.locale, d.locale, 35);
  const milestones: PaymentMilestone[] = Array.isArray(s.paymentMilestones)
    ? s.paymentMilestones
        .filter((m) => m && typeof m === "object")
        .slice(0, 12)
        .map((m, i) => ({
          id: str(m.id, `pm-${i + 1}`, 60) || `pm-${i + 1}`,
          label: str(m.label, "Milestone", 120),
          percent: num(m.percent, 0, 0, 100),
        }))
    : d.paymentMilestones;
  return {
    businessName: str(s.businessName, d.businessName, 120),
    businessNameIsPlaceholder: bool(s.businessNameIsPlaceholder, s.businessName === undefined),
    contactEmail: str(s.contactEmail, d.contactEmail, 200),
    contactPhone: str(s.contactPhone, d.contactPhone, 40),
    accentColor: typeof s.accentColor === "string" && HEX_RE.test(s.accentColor) ? s.accentColor : d.accentColor,
    tagline: str(s.tagline, d.tagline, 160),
    currency: supportedCurrency(currency) ? currency : d.currency,
    locale: supportedLocale(locale) ? locale : d.locale,
    hourlyRate: num(s.hourlyRate, d.hourlyRate, 0, 1_000_000),
    hourlyRateIsPlaceholder: bool(s.hourlyRateIsPlaceholder, s.hourlyRate === undefined),
    contingencyPercent: num(s.contingencyPercent, d.contingencyPercent, 0, 100),
    projectManagementPercent: num(s.projectManagementPercent, d.projectManagementPercent, 0, 100),
    qaPercent: num(s.qaPercent, d.qaPercent, 0, 100),
    launchHours: num(s.launchHours, d.launchHours, 0, 1000),
    taxLabel: str(s.taxLabel, d.taxLabel, 40),
    taxPercent: num(s.taxPercent, d.taxPercent, 0, 100),
    hoursPerWeek: num(s.hoursPerWeek, d.hoursPerWeek, 1, 168),
    showHoursToClient: bool(s.showHoursToClient, d.showHoursToClient),
    paymentMilestones: milestones,
    paymentDueDays: num(s.paymentDueDays, d.paymentDueDays, 0, 365),
    validityDays: num(s.validityDays, d.validityDays, 1, 365),
    paymentTermsReviewed: bool(s.paymentTermsReviewed, false),
    standardExclusions: Array.isArray(s.standardExclusions)
      ? s.standardExclusions.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 400)).slice(0, 30)
      : d.standardExclusions,
  };
}

/** Reasons the settings can't go on a client proposal yet. Empty when they can. */
export function settingsBlockers(s: ProposalSettings): string[] {
  const out: string[] = [];
  if (s.hourlyRateIsPlaceholder) out.push("Set your hourly rate. The one shown is a placeholder.");
  if (s.hourlyRate <= 0) out.push("Set an hourly rate above zero.");
  if (s.businessNameIsPlaceholder || !s.businessName.trim()) out.push("Add your business name for the proposal header.");
  if (!s.paymentTermsReviewed) out.push("Review the payment terms. They start as placeholders.");
  const sum = s.paymentMilestones.reduce((a, m) => a + m.percent, 0);
  if (s.paymentMilestones.length === 0) out.push("Add at least one payment milestone.");
  else if (Math.abs(sum - 100) > 0.001) out.push(`Payment milestones add up to ${sum}%, not 100%.`);
  return out;
}

export function formatMoney(amount: number, settings: Pick<ProposalSettings, "currency" | "locale">): string {
  try {
    return new Intl.NumberFormat(settings.locale, {
      style: "currency",
      currency: settings.currency,
      maximumFractionDigits: 0,
    }).format(Math.round(amount));
  } catch {
    return `${settings.currency} ${Math.round(amount).toLocaleString()}`;
  }
}

export function formatHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  return `${rounded} h`;
}

export function loadDefaultSettings(): ProposalSettings {
  if (typeof window === "undefined") return DEFAULT_PROPOSAL_SETTINGS;
  try {
    const raw = window.localStorage.getItem(PROPOSAL_SETTINGS_STORAGE_KEY);
    return raw ? normalizeSettings(JSON.parse(raw)) : DEFAULT_PROPOSAL_SETTINGS;
  } catch {
    return DEFAULT_PROPOSAL_SETTINGS;
  }
}

export function saveDefaultSettings(settings: ProposalSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROPOSAL_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage full or blocked: the settings still live on the project.
  }
}
