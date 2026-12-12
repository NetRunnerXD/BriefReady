import type { WorkspaceProject } from "@/types/project";
import type { ChangeOrder, ProposalLine, ProposalSettings, ProposalVersion } from "@/types/proposal";
import { formatHours, formatMoney } from "./settings";
import { projectDisplayName } from "@/lib/projects/display-name";

/**
 * Proposal documents. The client copy holds only scope lines that trace to a client quote, plus
 * your own terms; it carries no internal ranges, budget check or notes. It is only produced for an
 * approved version, so nothing goes to the client without the user's approval.
 */

function dateText(iso: string, settings: ProposalSettings): string {
  try {
    return new Date(iso).toLocaleDateString(settings.locale, { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

function addDays(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * 86_400_000).toISOString();
}

function bullets(lines: ProposalLine[] | string[], empty: string): string {
  const texts = lines.map((l) => (typeof l === "string" ? l : l.text)).filter((t) => t.trim());
  return texts.length ? texts.map((t) => `- ${t}`).join("\n") : `- ${empty}`;
}

export class ProposalNotApprovedError extends Error {
  constructor() {
    super("Approve this proposal before you produce the client copy.");
  }
}

export function proposalTitle(project: WorkspaceProject): string {
  return `Proposal: ${projectDisplayName(project)}`;
}

/** The client-facing proposal. Throws unless the version is approved. */
export function clientProposalMarkdown(project: WorkspaceProject, version: ProposalVersion): string {
  if (version.status !== "approved") throw new ProposalNotApprovedError();
  const s = version.settings;
  const money = (n: number) => formatMoney(n, s);
  const issued = version.approvedAt ?? version.createdAt;
  const contact = [s.contactEmail, s.contactPhone].filter(Boolean).join(" · ");

  const scope = version.parts.scope
    .map((section) => {
      const mod = version.modules.find((m) => m.type === section.moduleType);
      const hours = s.showHoursToClient && mod ? ` (${formatHours(mod.hours)})` : "";
      return `### ${section.title}${hours}\n${bullets(section.lines, "As agreed in the brief.")}`;
    })
    .join("\n\n");

  const priceRows = version.modules
    .map((m) => `| ${m.title} | ${s.showHoursToClient ? `${formatHours(m.hours)} | ` : ""}${money(m.cost)} |`)
    .join("\n");
  const head = s.showHoursToClient ? "| Item | Hours | Price |\n| --- | --- | --- |" : "| Item | Price |\n| --- | --- |";
  const blank = s.showHoursToClient ? " | " : "";
  const totalRows = [
    `| **Subtotal** | ${blank}**${money(version.totals.subtotal)}** |`,
    version.totals.contingency > 0 ? `| Contingency (${s.contingencyPercent}%) | ${blank}${money(version.totals.contingency)} |` : "",
    version.totals.tax > 0 ? `| ${s.taxLabel} (${s.taxPercent}%) | ${blank}${money(version.totals.tax)} |` : "",
    `| **Total** | ${blank}**${money(version.totals.total)}** |`,
  ]
    .filter(Boolean)
    .join("\n");

  const timeline = version.timeline.phases
    .map((p) => `- ${p.title}: ${p.weeks} week${p.weeks === 1 ? "" : "s"} (from week ${p.startWeek})`)
    .join("\n");

  const payments = version.payments.map((p) => `- ${p.label}: ${p.percent}% (${money(p.amount)})`).join("\n");

  return `# ${proposalTitle(project)}

**From:** ${s.businessName}${s.tagline ? ` · ${s.tagline}` : ""}${contact ? `\n**Contact:** ${contact}` : ""}
**Date:** ${dateText(issued, s)}
**Valid until:** ${dateText(addDays(issued, s.validityDays), s)}
**Reference:** Proposal v${version.number}

## Scope of work
Everything below comes from the confirmed brief and your own answers.

${scope}

## Price
${head}
${priceRows}
${totalRows}

## Timeline
About ${version.timeline.totalWeeks} week${version.timeline.totalWeeks === 1 ? "" : "s"} from the start date.

${timeline || "- To be agreed."}${version.timeline.clientDeadline ? `\n\nYour date: "${version.timeline.clientDeadline.text}"` : ""}

## Acceptance
${bullets(version.parts.acceptance, "The work is accepted when it matches the scope above.")}

## Assumptions
${bullets(version.parts.assumptions, "None.")}
${version.parts.openQuestions?.length ? `\n## Still to confirm\n${bullets(version.parts.openQuestions, "")}\n` : ""}
## Not included
${bullets(version.parts.exclusions, "Anything not listed in the scope above.")}

## Payment terms
${payments}

Each invoice is due within ${s.paymentDueDays} day${s.paymentDueDays === 1 ? "" : "s"}. Prices are in ${s.currency}. Changes to the scope are quoted as change orders before any work on them starts.
`;
}

/** Your own working copy: ranges, drivers, evidence, budget check and held-back items. Never for the client. */
export function internalEstimateMarkdown(project: WorkspaceProject, version: ProposalVersion): string {
  const s = version.settings;
  const money = (n: number) => formatMoney(n, s);
  const modules = version.modules
    .map((m) => {
      const drivers = m.contributions
        .filter((c) => c.hours > 0)
        .map((c) => {
          const item = version.scope.find((i) => i.id === c.scopeItemId);
          const quote = item?.evidence.find((e) => e.verified)?.quote;
          return `  - ${c.hours} h: ${c.driver}${item ? ` [${item.title}]` : ""}${quote ? ` — "${quote}"` : ""}`;
        })
        .join("\n");
      const override = m.overrideHours !== undefined ? ` (your figure; estimate ${m.hoursExpected} h)` : "";
      return `- **${m.title}**: ${m.hours} h${override}, range ${m.hoursLow}–${m.hoursHigh} h, ${money(m.cost)}${
        m.basis === "delivery_overhead" ? " (from your settings)" : ""
      }${drivers ? `\n${drivers}` : ""}`;
    })
    .join("\n");
  const budget = version.budgetCheck
    ? `\n## Budget check\nClient said: "${version.budgetCheck.text}". ${
        version.budgetCheck.status === "over"
          ? `The total is above ${money(version.budgetCheck.max ?? 0)}.`
          : version.budgetCheck.status === "within"
            ? "The total is within it."
            : "Couldn't compare (no amount or a different currency)."
      }\n`
    : "";
  const deadline = version.timeline.clientDeadline
    ? `\nClient's date: "${version.timeline.clientDeadline.text}" (${version.timeline.fit}).`
    : "";
  return `# Internal estimate: ${projectDisplayName(project)} (v${version.number}, ${version.status}${version.preliminary ? ", preliminary" : ""})
Rate ${money(s.hourlyRate)}/h${s.hourlyRateIsPlaceholder ? " (PLACEHOLDER)" : ""}. Not for the client.

## Modules
${modules}

## Totals
- Hours: ${version.totals.hours} (range ${version.totals.hoursLow}–${version.totals.hoursHigh})
- Subtotal ${money(version.totals.subtotal)}, contingency ${money(version.totals.contingency)}, ${s.taxLabel} ${money(version.totals.tax)}
- Total ${money(version.totals.total)}

## Timeline
${version.timeline.totalWeeks} weeks at ${s.hoursPerWeek} h/week.${deadline}
${budget}
## Held back (no client quote)
${bullets(version.parts.heldBack, "Nothing.")}
`;
}

export function changeOrderMarkdown(project: WorkspaceProject, order: ChangeOrder, settings: ProposalSettings): string {
  if (order.status !== "approved") throw new ProposalNotApprovedError();
  const money = (n: number) => formatMoney(n, settings);
  const sign = (n: number, f: (x: number) => string) => (n > 0 ? `+${f(n)}` : n < 0 ? `−${f(Math.abs(n))}` : f(0));
  const changes = order.changes
    .map((c) => {
      const quote = c.evidence.find((e) => e.verified && e.kind === "client_answer")?.quote ?? c.evidence.find((e) => e.verified)?.quote;
      if (c.kind === "added") return `- Added: ${c.title}${quote ? ` ("${quote}")` : ""}`;
      if (c.kind === "removed") return `- Removed: ${c.title}`;
      return `- Changed: ${c.title}${quote ? ` (now: "${quote}")` : ""}`;
    })
    .join("\n");
  const rows = order.moduleDeltas
    .map((d) => `| ${d.title} | ${sign(d.hoursDelta, (x) => `${x} h`)} | ${sign(d.costDelta, money)} |`)
    .join("\n");
  return `# Change order CO-${order.number}: ${projectDisplayName(project)}

**From:** ${settings.businessName}
**Date:** ${dateText(order.decidedAt ?? order.createdAt, settings)}

## What changes
${changes || "- No changes."}

## Effect on price
| Item | Hours | Price |
| --- | --- | --- |
${rows}
${order.contingencyDelta ? `| Contingency | | ${sign(order.contingencyDelta, money)} |\n` : ""}${order.taxDelta ? `| ${settings.taxLabel} | | ${sign(order.taxDelta, money)} |\n` : ""}| **Total change** | **${sign(order.hoursDelta, (x) => `${x} h`)}** | **${sign(order.totalDelta, money)}** |

## Effect on timeline
${order.weeksDelta === 0 ? "No change to the timeline." : `${sign(order.weeksDelta, (x) => `${x} week${x === 1 ? "" : "s"}`)} on the timeline.`}

Work on these changes starts once you approve this change order.
`;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function inline(text: string): string {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

/** A branded, printable HTML page from proposal markdown. Colours come only from the validated accent. */
export function proposalHtml(markdown: string, settings: ProposalSettings, title: string): string {
  const accent = /^#[0-9a-fA-F]{6}$/.test(settings.accentColor) ? settings.accentColor : "#2563eb";
  const out: string[] = [];
  let table: string[][] | null = null;
  let list = false;
  const flushTable = () => {
    if (!table) return;
    const [head, ...rows] = table;
    out.push(
      `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`
    );
    table = null;
  };
  const flushList = () => {
    if (list) out.push("</ul>");
    list = false;
  };
  for (const line of markdown.split("\n")) {
    if (line.startsWith("|")) {
      flushList();
      const cells = line.split("|").slice(1, -1).map((c) => c.trim());
      if (cells.every((c) => /^-+$/.test(c))) continue;
      table = table ?? [];
      table.push(cells);
      continue;
    }
    flushTable();
    if (line.startsWith("- ") || line.startsWith("  - ")) {
      if (!list) out.push("<ul>");
      list = true;
      out.push(`<li>${inline(line.replace(/^\s*- /, ""))}</li>`);
      continue;
    }
    flushList();
    if (line.startsWith("# ")) out.push(`<h1>${inline(line.slice(2))}</h1>`);
    else if (line.startsWith("## ")) out.push(`<h2>${inline(line.slice(3))}</h2>`);
    else if (line.startsWith("### ")) out.push(`<h3>${inline(line.slice(4))}</h3>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  flushTable();
  flushList();
  return `<!doctype html>
<html><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title>
<style>
@page { margin: 18mm; }
body { font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif; color: #0d1c2e; line-height: 1.55; max-width: 800px; margin: 0 auto; padding: 24px; }
.brand { border-bottom: 3px solid ${accent}; padding-bottom: 12px; margin-bottom: 8px; font-weight: 700; font-size: 18px; color: ${accent}; }
h1 { font-size: 24px; margin: 12px 0 8px; }
h2 { font-size: 17px; color: ${accent}; margin: 24px 0 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
h3 { font-size: 14px; margin: 14px 0 4px; }
p, li, td, th { font-size: 13px; }
table { border-collapse: collapse; width: 100%; margin: 8px 0; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; }
th { background: #f8fafc; }
td:last-child, th:last-child { text-align: right; }
</style></head>
<body><div class="brand">${escapeHtml(settings.businessName)}</div>
${out.join("\n")}
</body></html>`;
}
