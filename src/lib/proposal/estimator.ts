import type {
  EstimateTotals,
  EstimatedModule,
  ModuleContribution,
  ModuleType,
  ProposalSettings,
  ScopeItem,
} from "@/types/proposal";
import { VAGUE_PATTERNS } from "@/lib/analysis/vague-terms";

/**
 * Deterministic, explainable estimates. Each confirmed build item is matched to one or more
 * modules by its own words; each module's hours come from a small rule with the reason written
 * out. The numbers are a starting point the user can override per module.
 */

export const MODULE_TITLES: Record<ModuleType, string> = {
  design: "Visual design",
  pages: "Pages and templates",
  portal: "Customer portal and accounts",
  leads: "Lead capture and forms",
  crm_integration: "CRM and marketing integration",
  payments: "Payments and checkout",
  integration: "Other integrations",
  cms: "Content management and blog",
  migration: "Migration from the current site",
  multilingual: "Languages and translation setup",
  search: "Search and filters",
  seo: "Search engine basics",
  accessibility: "Accessibility and usability",
  performance: "Speed and performance",
  analytics: "Analytics setup",
  copywriting: "Copywriting",
  hosting: "Hosting and deployment",
  mobile_app: "Mobile app",
  admin: "Admin tools",
  other: "Other requested work",
  project_management: "Project management and communication",
  qa: "Testing and fixes",
  launch: "Launch and handover",
};

const OVERHEAD_TYPES: ModuleType[] = ["project_management", "qa", "launch"];

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
};

const LANGUAGES = [
  "english", "hindi", "bengali", "bangla", "tamil", "telugu", "marathi", "gujarati", "kannada",
  "malayalam", "punjabi", "urdu", "odia", "french", "german", "spanish", "portuguese", "italian",
  "dutch", "arabic", "chinese", "mandarin", "japanese", "korean", "russian", "turkish",
];

/** Removes things the client said they don't want ("no blog", "without a portal"). */
export function stripNegated(text: string): string {
  return text.replace(
    /\b(?:no|without|excluding|except|drop(?:ping)?|remove|not (?:need(?:ing)?|including|include))\s+(?:a |an |the |any |our )?[a-z-]+(?:\s+(?:page|pages|section|module))?/gi,
    " "
  );
}

/** "12 pages", "twelve screens", "6 service pages". The first count wins. */
export function parsePageCount(text: string): number | null {
  const m = text.match(/\b(\d{1,3}|[a-z]+)\s+(?:[a-z-]+\s+){0,2}(?:pages?|screens?)\b/i);
  if (!m) return null;
  const raw = m[1].toLowerCase();
  const n = /^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw];
  return n && n > 0 && n <= 500 ? n : null;
}

/** "homepage, menu page and contact page" → 3, when no number is given. */
function countNamedPages(text: string): number {
  const named = new Set<string>();
  for (const m of text.matchAll(/\b([a-z-]+)\s+page\b/gi)) named.add(m[1].toLowerCase());
  if (/\bhome ?page\b/i.test(text)) named.add("home");
  return named.size;
}

export function countLanguages(text: string): number {
  const lower = text.toLowerCase();
  return LANGUAGES.filter((l) => new RegExp(`\\b${l}\\b`).test(lower)).length;
}

function isVague(text: string): boolean {
  return VAGUE_PATTERNS.some((p) => p.regex.test(text));
}

/** Specific, quoted words are fairly certain; the newest quote decides (a later answer clears up "modern"). */
function baseUncertainty(item: ScopeItem): number {
  if (!item.hasClientQuote) return 0.4;
  const latest = item.evidence.filter((e) => e.verified).at(-1)?.quote ?? item.text;
  return isVague(latest) ? 0.3 : 0.15;
}

interface Rule {
  type: ModuleType;
  test: RegExp;
  /** Hours for the items matched to this module, with reasons. */
  estimate: (items: ScopeItem[]) => ModuleContribution[];
}

/** First item gets the base hours, each further item a small extra for added detail. */
function fixed(base: number, extra: number, why: string, bonus?: { test: RegExp; hours: number; why: string }) {
  return (items: ScopeItem[]): ModuleContribution[] =>
    items.map((item, i) => {
      const plus = i === 0 && bonus && bonus.test.test(item.text) ? bonus.hours : 0;
      const hours = (i === 0 ? base : extra) + plus;
      return {
        scopeItemId: item.id,
        hours,
        driver: i === 0 ? `${why}${plus ? `; ${bonus!.why}` : ""}` : "More detail on the same module",
        uncertainty: baseUncertainty(item),
      };
    });
}

const RULES: Rule[] = [
  {
    type: "design",
    test: /\b(design|redesign|visual|look and feel|brand(?:ing)?|style guide|ui|ux|premium|modern|corporate|mock-?ups?|figma|wireframes?)\b/i,
    estimate: fixed(24, 4, "Design direction, key page layouts and one round of revisions", {
      test: /\b(premium|brand(?:ing)?|style guide)\b/i,
      hours: 8,
      why: "brand-led look adds 8 h",
    }),
  },
  {
    type: "pages",
    test: /\b(pages?|screens?|home ?page|site ?map|site structure)\b/i,
    estimate: (items) => {
      const counted = items.map((item) => ({ item, n: parsePageCount(item.text) }));
      const best = counted.reduce<{ item: ScopeItem; n: number } | null>(
        (acc, c) => (c.n && (!acc || c.n > acc.n) ? { item: c.item, n: c.n } : acc),
        null
      );
      return items.map((item) => {
        if (best && item === best.item) {
          return {
            scopeItemId: item.id,
            hours: 8 + 5 * best.n,
            driver: `${best.n} pages at 5 h each, plus 8 h for shared templates and navigation`,
            uncertainty: baseUncertainty(item),
          };
        }
        if (!best && item === items[0]) {
          const named = countNamedPages(item.text);
          const n = Math.max(named, 3);
          return {
            scopeItemId: item.id,
            hours: 8 + 5 * n,
            driver: named
              ? `${named} named pages at 5 h each, plus 8 h for templates (no page count given)`
              : "No page count given; priced as 3 pages at 5 h each, plus 8 h for templates",
            uncertainty: Math.max(0.35, baseUncertainty(item)),
          };
        }
        return { scopeItemId: item.id, hours: 0, driver: "Covered by the page count above", uncertainty: 0 };
      });
    },
  },
  {
    type: "portal",
    test: /\b(portal|log ?in|sign ?in|user accounts?|customer accounts?|dashboard|members? area|customer area)\b/i,
    estimate: (items) =>
      items.map((item, i) => {
        const features = [
          [/\btrack(?:ing)?\b|\bshipments?\b|\border status\b/i, "tracking"],
          [/\binvoices?\b|\bbilling\b|\bstatements?\b/i, "invoices"],
          [/\bdocuments?\b|\buploads?\b|\bfiles?\b/i, "documents"],
          [/\bnotifications?\b|\balerts?\b/i, "notifications"],
          [/\breports?\b|\banalytics dashboard\b/i, "reports"],
        ] as const;
        const found = features.filter(([re]) => re.test(item.text)).map(([, name]) => name);
        const hours = (i === 0 ? 40 : 0) + 12 * found.length;
        return {
          scopeItemId: item.id,
          hours: hours || 4,
          driver:
            (i === 0 ? "Sign-in, accounts and portal shell (40 h)" : "More portal detail") +
            (found.length ? `; ${found.join(", ")} at 12 h each` : ""),
          uncertainty: Math.max(0.25, baseUncertainty(item)),
        };
      }),
  },
  {
    type: "leads",
    test: /\b(leads?|enquir(?:y|ies)|inquir(?:y|ies)|contact form|quote form|forms?|request a quote|call ?back)\b/i,
    estimate: fixed(12, 3, "Lead or contact forms with validation, spam protection and email notice"),
  },
  {
    type: "crm_integration",
    test: /\b(hubspot|salesforce|zoho|pipedrive|crm|mailchimp|brevo|zapier)\b/i,
    estimate: fixed(16, 2, "Connect forms to the named CRM or marketing tool"),
  },
  {
    type: "payments",
    test: /\b(payments?|checkout|stripe|razorpay|paypal|e-?commerce|online shop|cart)\b/i,
    estimate: fixed(32, 4, "Payment provider set-up, checkout flow and receipts"),
  },
  {
    type: "integration",
    test: /\b(api|apis|integrat\w*|webhooks?|erp|sap|third[- ]party)\b/i,
    estimate: fixed(16, 8, "One integration with an external system", {
      test: /\b(erp|sap)\b/i,
      hours: 16,
      why: "ERP work adds 16 h",
    }),
  },
  {
    type: "cms",
    test: /\b(blog|cms|news|articles?|content management|edit (?:the )?content)\b/i,
    estimate: fixed(16, 2, "Editable content and blog set-up, with a short training session"),
  },
  {
    type: "migration",
    test: /\b(wordpress|migrat\w*|existing (?:site|website|content)|current (?:site|website)|move (?:our|the) content|redirects?)\b/i,
    estimate: fixed(16, 4, "Move content from the current site and set up redirects"),
  },
  {
    type: "multilingual",
    test: /\b(multilingual|bilingual|multiple languages|languages?|translations?|translated|i18n|locali[sz]\w*|hindi|bengali|bangla|tamil|telugu|marathi|gujarati|kannada|malayalam|punjabi|urdu|odia|french|german|spanish|portuguese|italian|dutch|arabic|chinese|mandarin|japanese|korean|russian|turkish)\b/i,
    estimate: (items) =>
      items.map((item, i) => {
        const n = countLanguages(item.text);
        const extra = Math.max(1, n - 1);
        return {
          scopeItemId: item.id,
          hours: i === 0 ? 16 + 10 * extra : 2,
          driver:
            i === 0
              ? `Language switching set-up (16 h) plus ${extra} extra language${extra === 1 ? "" : "s"} at 10 h each${n ? "" : " (languages not named)"}`
              : "More detail on languages",
          uncertainty: n ? baseUncertainty(item) : 0.4,
        };
      }),
  },
  {
    type: "seo",
    test: /\b(seo|search engines?|search visibility|search rankings?|google rankings?|meta tags)\b/i,
    estimate: fixed(8, 2, "Titles, descriptions, sitemap and basic search engine set-up"),
  },
  {
    type: "search",
    test: /\b(site search|search bar|search box|search function\w*|filters?|filtering)\b/i,
    estimate: fixed(12, 2, "On-site search and filters"),
  },
  {
    type: "accessibility",
    test: /\b(accessib\w*|wcag|a11y|screen readers?|usability|easy to use)\b/i,
    estimate: fixed(10, 2, "Accessibility checks and fixes to the stated standard", {
      test: /\bwcag\b/i,
      hours: 6,
      why: "a named WCAG level adds 6 h of testing",
    }),
  },
  {
    type: "performance",
    test: /\b(fast|speed|performance|load(?:s|ing)? (?:in|under)|core web vitals|lighthouse)\b/i,
    estimate: fixed(8, 2, "Image, caching and page-speed work to the stated target"),
  },
  {
    type: "analytics",
    test: /\b(analytics|google tag|gtm|tracking code|pixel)\b/i,
    estimate: fixed(4, 1, "Analytics and event tracking set-up"),
  },
  {
    type: "copywriting",
    test: /\b(copy|copywrit\w*|write (?:the )?(?:text|content))\b/i,
    estimate: (items) =>
      items.map((item, i) => {
        const n = parsePageCount(item.text);
        return {
          scopeItemId: item.id,
          hours: i === 0 ? (n ? 3 * n : 16) : 2,
          driver: i === 0 ? (n ? `Copy for ${n} pages at 3 h each` : "Copywriting, page count not given") : "More copy detail",
          uncertainty: n ? baseUncertainty(item) : 0.4,
        };
      }),
  },
  {
    type: "hosting",
    test: /\b(hosting|deploy\w*|domain|servers?|aws|azure|gcp|vercel|netlify|cloud)\b/i,
    estimate: (items) =>
      items.map((item, i) => {
        const theirs = /\b(we have|already have|our (?:own )?(?:hosting|server|aws|domain))\b/i.test(item.text);
        return {
          scopeItemId: item.id,
          hours: i === 0 ? (theirs ? 6 : 10) : 1,
          driver: i === 0 ? (theirs ? "Deploy to the client's own hosting" : "Set up hosting and deploy") : "More hosting detail",
          uncertainty: baseUncertainty(item),
        };
      }),
  },
  {
    type: "mobile_app",
    test: /\b(android|ios|iphone|mobile app|app store|play store)\b/i,
    estimate: fixed(80, 16, "A mobile app is a project of its own; this is a first rough figure"),
  },
  {
    type: "admin",
    test: /\b(admin|back ?office|manage (?:orders|users|content|bookings))\b/i,
    estimate: fixed(16, 4, "Admin screens to manage the data"),
  },
];

/**
 * The words an item is estimated from: its title and the client's verified quotes. Analyzer prose
 * ("confirm the exact integration scope") is used only when there is no quote, so boilerplate
 * can't add modules the client never asked for.
 */
export function itemWords(item: ScopeItem): string {
  const quotes = item.evidence.filter((e) => e.verified).map((e) => e.quote.trim()).filter(Boolean);
  const body = quotes.length > 0 ? quotes.join(". ") : item.text;
  return stripNegated(`${item.title}. ${body}`);
}

/** The pattern that puts words into a module, for quoting only the relevant part of an answer. */
export function moduleTest(type: ModuleType): RegExp | undefined {
  return RULES.find((r) => r.type === type)?.test;
}

/** Which modules an item's own words point to. Words the client negated are ignored. */
export function classifyScopeItem(item: ScopeItem): ModuleType[] {
  const text = itemWords(item);
  const types = RULES.filter((r) => r.test.test(text)).map((r) => r.type);
  return types.length > 0 ? types : ["other"];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function moduleFrom(
  type: ModuleType,
  contributions: ModuleContribution[],
  basis: EstimatedModule["basis"],
  rate: number,
  override?: number
): EstimatedModule {
  const expected = contributions.reduce((a, c) => a + c.hours, 0);
  const low = contributions.reduce((a, c) => a + c.hours * (1 - c.uncertainty), 0);
  // Work runs over more often than under, so the high end is wider.
  const high = contributions.reduce((a, c) => a + c.hours * (1 + c.uncertainty * 1.5), 0);
  const hours = override !== undefined && Number.isFinite(override) && override >= 0 ? override : expected;
  return {
    type,
    title: MODULE_TITLES[type],
    basis,
    contributions,
    hoursLow: round1(low),
    hoursExpected: round1(expected),
    hoursHigh: round1(high),
    ...(override !== undefined && Number.isFinite(override) && override >= 0 ? { overrideHours: override } : {}),
    hours: round1(hours),
    cost: Math.round(round1(hours) * rate),
  };
}

export interface EstimateResult {
  modules: EstimatedModule[];
  totals: EstimateTotals;
}

/**
 * Estimates the build items in a scope. Delivery overheads (project management, testing, launch)
 * come from the settings, scaled to the build hours.
 */
export function estimateScope(
  scope: ScopeItem[],
  settings: ProposalSettings,
  overrides: Partial<Record<ModuleType, number>> = {}
): EstimateResult {
  // Rules read the same words the item was classified by.
  const build = scope.filter((s) => s.role === "build").map((s) => ({ ...s, text: itemWords(s) }));
  const byType = new Map<ModuleType, ScopeItem[]>();
  for (const item of build) {
    for (const type of classifyScopeItem(item)) {
      byType.set(type, [...(byType.get(type) ?? []), item]);
    }
  }

  const rate = settings.hourlyRate;
  const modules: EstimatedModule[] = [];
  const order = [...RULES.map((r) => r.type), "other" as ModuleType];
  for (const type of order) {
    const items = byType.get(type);
    if (!items?.length) continue;
    const contributions =
      type === "other"
        ? items.map((item) => ({
            scopeItemId: item.id,
            hours: 12,
            driver: "No rule matched these words; priced as a small feature. Check this one.",
            uncertainty: 0.4,
          }))
        : RULES.find((r) => r.type === type)!.estimate(items);
    modules.push(moduleFrom(type, contributions, "client_scope", rate, overrides[type]));
  }

  const buildHours = modules.reduce((a, m) => a + m.hours, 0);
  const buildLow = modules.reduce((a, m) => a + m.hoursLow, 0);
  const buildHigh = modules.reduce((a, m) => a + m.hoursHigh, 0);
  if (buildHours > 0) {
    const overheadHours: Record<"project_management" | "qa" | "launch", number> = {
      project_management: (buildHours * settings.projectManagementPercent) / 100,
      qa: (buildHours * settings.qaPercent) / 100,
      launch: settings.launchHours,
    };
    for (const type of OVERHEAD_TYPES as Array<keyof typeof overheadHours>) {
      const hours = overheadHours[type];
      if (hours <= 0 && overrides[type] === undefined) continue;
      // Overheads move with the build range.
      const spread = buildHours > 0 ? { low: buildLow / buildHours, high: buildHigh / buildHours } : { low: 1, high: 1 };
      const m = moduleFrom(type, [], "delivery_overhead", rate, overrides[type]);
      const expected = round1(hours);
      const used = m.overrideHours ?? expected;
      modules.push({
        ...m,
        hoursExpected: expected,
        hoursLow: type === "launch" ? expected : round1(hours * spread.low),
        hoursHigh: type === "launch" ? expected : round1(hours * spread.high),
        hours: round1(used),
        cost: Math.round(round1(used) * rate),
      });
    }
  }

  return { modules, totals: computeTotals(modules, settings) };
}

export function computeTotals(modules: EstimatedModule[], settings: ProposalSettings): EstimateTotals {
  const buildHours = modules.filter((m) => m.basis === "client_scope").reduce((a, m) => a + m.hours, 0);
  const overheadHours = modules.filter((m) => m.basis === "delivery_overhead").reduce((a, m) => a + m.hours, 0);
  const subtotal = modules.reduce((a, m) => a + m.cost, 0);
  const contingency = Math.round((subtotal * settings.contingencyPercent) / 100);
  const tax = Math.round(((subtotal + contingency) * settings.taxPercent) / 100);
  return {
    buildHours: round1(buildHours),
    overheadHours: round1(overheadHours),
    hours: round1(buildHours + overheadHours),
    hoursLow: round1(modules.reduce((a, m) => a + Math.min(m.hoursLow, m.hours), 0)),
    hoursHigh: round1(modules.reduce((a, m) => a + Math.max(m.hoursHigh, m.hours), 0)),
    subtotal,
    contingency,
    tax,
    total: subtotal + contingency + tax,
  };
}

/** Applies one module's hours and recomputes cost and totals. */
export function withModuleHours(
  modules: EstimatedModule[],
  type: ModuleType,
  hours: number | undefined,
  settings: ProposalSettings
): { modules: EstimatedModule[]; totals: EstimateTotals } {
  const next = modules.map((m) => {
    if (m.type !== type) return m;
    const used = hours === undefined ? m.hoursExpected : Math.max(0, hours);
    const { overrideHours: _drop, ...rest } = m;
    void _drop;
    return {
      ...rest,
      ...(hours === undefined ? {} : { overrideHours: used }),
      hours: round1(used),
      cost: Math.round(round1(used) * settings.hourlyRate),
    };
  });
  return { modules: next, totals: computeTotals(next, settings) };
}
