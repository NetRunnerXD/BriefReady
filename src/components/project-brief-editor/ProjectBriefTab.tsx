"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CircleCheck, CircleDashed, Copy, Download, Eye, PenLine, Plus, RotateCcw, X } from "lucide-react";
import type { AnalysisMode, BriefListItem, BriefTextField, EditableProjectBrief } from "@/types/analysis";
import { cn } from "@/lib/cn";
import { copyToClipboard, downloadTextFile, formatBriefMarkdown, formatBriefText } from "@/lib/utils/export";

interface ProjectBriefTabProps {
  brief: EditableProjectBrief;
  analysisMode: AnalysisMode;
  onChange: (updated: EditableProjectBrief) => void;
  onFeedback: (type: "success" | "error", message: string) => void;
}

type TextFieldKey = "projectTitle" | "projectOverview" | "confirmedTimeline" | "acceptanceCriteria";

type ListFieldKey =
  | "confirmedObjectives"
  | "confirmedDeliverables"
  | "confirmedFeatures"
  | "confirmedConstraints"
  | "confirmedResponsibilities"
  | "openDecisions"
  | "scopeClarificationNotes";

type SectionDef =
  | { kind: "text"; key: TextFieldKey; title: string; empty: string }
  | { kind: "list"; key: ListFieldKey; title: string; empty: string; itemNoun: string };

/** The brief in reading order. Numbers in the document follow this list. */
const SECTIONS: SectionDef[] = [
  { kind: "text", key: "projectTitle", title: "Project title", empty: "Name the project." },
  { kind: "text", key: "projectOverview", title: "Overview", empty: "What is being built, and for whom?" },
  { kind: "list", key: "confirmedObjectives", title: "Objectives", empty: "The client hasn't said what this should achieve.", itemNoun: "objective" },
  { kind: "list", key: "confirmedDeliverables", title: "Deliverables", empty: "No deliverables confirmed yet.", itemNoun: "deliverable" },
  { kind: "list", key: "confirmedFeatures", title: "Features", empty: "No features confirmed yet.", itemNoun: "feature" },
  { kind: "list", key: "confirmedConstraints", title: "Constraints", empty: "No budget, technical or legal limits stated.", itemNoun: "constraint" },
  { kind: "text", key: "confirmedTimeline", title: "Timeline", empty: "No launch date or milestones agreed." },
  { kind: "list", key: "confirmedResponsibilities", title: "Responsibilities", empty: "Who supplies content, hosting and sign-off isn't settled.", itemNoun: "responsibility" },
  { kind: "text", key: "acceptanceCriteria", title: "Acceptance criteria", empty: "How will both sides agree the work is done?" },
  { kind: "list", key: "openDecisions", title: "Open decisions", empty: "Nothing left to decide.", itemNoun: "decision" },
  { kind: "list", key: "scopeClarificationNotes", title: "Scope notes", empty: "No notes.", itemNoun: "note" },
];

/** ready: from the request. edited: you changed it. open: still needs the client. */
type SectionState = "ready" | "edited" | "open";

const PLACEHOLDER_VALUES = new Set(["", "to be confirmed", "tbc", "not stated"]);

function isOpenText(field: BriefTextField): boolean {
  return field.source === "to_be_confirmed" || PLACEHOLDER_VALUES.has(field.value.trim().toLowerCase());
}

function sectionState(def: SectionDef, brief: EditableProjectBrief): SectionState {
  if (def.kind === "text") {
    const field = brief[def.key];
    if (isOpenText(field)) return "open";
    return field.source === "user_edited" ? "edited" : "ready";
  }
  const items = brief[def.key].filter((i) => i.text.trim());
  // Open decisions are the one list where having items means work is left.
  if (def.key === "openDecisions") return items.length > 0 ? "open" : "ready";
  if (def.key === "scopeClarificationNotes") return items.some((i) => i.source !== "extracted") ? "edited" : "ready";
  if (items.length === 0) return "open";
  return items.some((i) => i.source !== "extracted") ? "edited" : "ready";
}

const STATE_META: Record<SectionState, { label: string; icon: typeof CircleCheck; ink: string }> = {
  ready: { label: "From the request", icon: CircleCheck, ink: "text-confirmed" },
  edited: { label: "Edited by you", icon: PenLine, ink: "text-action" },
  open: { label: "To confirm", icon: CircleDashed, ink: "text-unclear" },
};

const sectionId = (key: string) => `brief-sec-${key}`;

/** A textarea that grows with its text, so long items are never cut off. */
function GrowingText({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  return <textarea ref={ref} rows={1} className={cn("brief-field", className)} {...props} />;
}

export function ProjectBriefTab({ brief, analysisMode, onChange, onFeedback }: ProjectBriefTabProps) {
  const [editing, setEditing] = useState(true);
  const [activeKey, setActiveKey] = useState<string>(SECTIONS[0].key);
  const focusItemRef = useRef<string | null>(null);
  const sourceWord = analysisMode === "ai" ? "AI" : "rules";

  const states = SECTIONS.map((def) => sectionState(def, brief));
  const readyCount = states.filter((s) => s !== "open").length;
  const openCount = SECTIONS.length - readyCount;

  // Highlight the outline entry for the section in view.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveKey(visible[0].target.id.replace("brief-sec-", ""));
      },
      { rootMargin: "-80px 0px -65% 0px" }
    );
    SECTIONS.forEach((s) => {
      const el = document.getElementById(sectionId(s.key));
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [editing]);

  // Move focus to a list item that was just added by Enter or the add button.
  useEffect(() => {
    const id = focusItemRef.current;
    if (!id) return;
    focusItemRef.current = null;
    document.getElementById(`brief-item-${id}`)?.focus();
  });

  const jumpTo = (key: string) => {
    const el = document.getElementById(sectionId(key));
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.querySelector<HTMLElement>("textarea")?.focus({ preventScroll: true });
  };

  const updateTextField = (key: TextFieldKey, newValue: string) => {
    const current = brief[key];
    const backToOriginal = newValue === current.originalValue;
    onChange({
      ...brief,
      [key]: {
        ...current,
        value: newValue,
        source: backToOriginal ? (current.isConfirmed ? "extracted" : "to_be_confirmed") : "user_edited",
      },
    });
  };

  const revertTextField = (key: TextFieldKey) => {
    const current = brief[key];
    onChange({
      ...brief,
      [key]: { ...current, value: current.originalValue, source: current.isConfirmed ? "extracted" : "to_be_confirmed" },
    });
  };

  const updateListItem = (key: ListFieldKey, id: string, newText: string) => {
    onChange({
      ...brief,
      [key]: brief[key].map((item) => {
        if (item.id !== id) return item;
        const backToOriginal = item.originalText !== undefined && newText === item.originalText;
        return {
          ...item,
          text: newText,
          source:
            item.source === "user_added"
              ? ("user_added" as const)
              : backToOriginal
                ? ("extracted" as const)
                : ("user_edited" as const),
        };
      }),
    });
  };

  const addListItem = (key: ListFieldKey, afterId?: string) => {
    const newItem: BriefListItem = { id: `${key}-user-${crypto.randomUUID()}`, text: "", source: "user_added" };
    const list = [...brief[key]];
    const at = afterId ? list.findIndex((i) => i.id === afterId) + 1 : list.length;
    list.splice(at, 0, newItem);
    focusItemRef.current = newItem.id;
    onChange({ ...brief, [key]: list });
  };

  const removeListItem = (key: ListFieldKey, id: string, focusPrevious = false) => {
    const list = brief[key];
    const index = list.findIndex((i) => i.id === id);
    if (focusPrevious && index > 0) focusItemRef.current = list[index - 1].id;
    onChange({ ...brief, [key]: list.filter((item) => item.id !== id) });
  };

  const handleCopyBrief = async () => {
    const res = await copyToClipboard(formatBriefMarkdown(brief));
    if (res.ok) onFeedback("success", "Brief copied as Markdown.");
    else onFeedback("error", res.error ?? "Couldn't copy the brief. Select the text and copy it instead.");
  };

  const slug =
    (brief.projectTitle.value || "project-brief")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "brief";

  const renderText = (def: Extract<SectionDef, { kind: "text" }>) => {
    const field = brief[def.key];
    const open = isOpenText(field);
    if (!editing) {
      return open ? (
        <p className="text-[16px] text-graphite italic">To be confirmed.</p>
      ) : (
        <p className="text-[16px] leading-relaxed whitespace-pre-wrap text-ink">{field.value}</p>
      );
    }
    return (
      <div className="group/field relative">
        <GrowingText
          id={`brief-${def.key}`}
          aria-labelledby={`${sectionId(def.key)}-h`}
          value={PLACEHOLDER_VALUES.has(field.value.trim().toLowerCase()) && field.source !== "user_edited" ? "" : field.value}
          onChange={(e) => updateTextField(def.key, e.target.value)}
          placeholder={`To be confirmed. ${def.empty}`}
          className="text-[16px] leading-relaxed"
        />
        {field.source === "user_edited" && field.originalValue.trim() && (
          <button
            type="button"
            onClick={() => revertTextField(def.key)}
            className="mt-1 inline-flex items-center gap-1 rounded-[var(--radius-control)] px-1.5 py-0.5 text-[13px] font-medium text-graphite hover:bg-sunk hover:text-ink"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Undo my edit
          </button>
        )}
      </div>
    );
  };

  const renderList = (def: Extract<SectionDef, { kind: "list" }>) => {
    const items = brief[def.key];
    const filled = items.filter((i) => i.text.trim());
    if (!editing) {
      return filled.length === 0 ? (
        <p className="text-[16px] text-graphite italic">{def.key === "openDecisions" || def.key === "scopeClarificationNotes" ? def.empty : "To be confirmed."}</p>
      ) : (
        <ul className="brief-bullets space-y-2 text-[16px] leading-relaxed text-ink">
          {filled.map((item) => (
            <li key={item.id}>
              <ItemText text={item.text} />
            </li>
          ))}
        </ul>
      );
    }
    return (
      <div>
        {items.length === 0 ? (
          <p className="py-1 text-[15px] text-graphite">{def.empty}</p>
        ) : (
          <ul className="-ml-3 space-y-0.5">
            {items.map((item) => {
              const mark = item.source === "extracted" ? "ready" : "edited";
              return (
                <li key={item.id} className="group/item relative flex items-start gap-2 pl-3">
                  <span
                    className={cn("brief-mark absolute top-2 bottom-2 left-0 w-[3px] rounded-full", mark === "ready" ? "bg-confirmed-fill" : "bg-action")}
                    title={mark === "ready" ? `From the request (${sourceWord})` : item.source === "user_added" ? "Added by you" : "Edited by you"}
                    aria-hidden="true"
                  />
                  <GrowingText
                    id={`brief-item-${item.id}`}
                    aria-label={`${def.title}: ${def.itemNoun}`}
                    aria-describedby={`${item.id}-src`}
                    value={item.text}
                    onChange={(e) => updateListItem(def.key, item.id, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        addListItem(def.key, item.id);
                      } else if (e.key === "Backspace" && item.text === "") {
                        e.preventDefault();
                        removeListItem(def.key, item.id, true);
                      }
                    }}
                    placeholder={`Describe the ${def.itemNoun}`}
                    className="min-w-0 flex-1 text-[16px] leading-relaxed"
                  />
                  <span id={`${item.id}-src`} className="sr-only">
                    {mark === "ready" ? `From the request (${sourceWord})` : item.source === "user_added" ? "Added by you" : "Edited by you"}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeListItem(def.key, item.id)}
                    aria-label={`Remove ${def.itemNoun}`}
                    className="mt-1.5 shrink-0 rounded-[var(--radius-control)] p-1 text-graphite opacity-0 transition-opacity group-focus-within/item:opacity-100 group-hover/item:opacity-100 hover:bg-missing-wash hover:text-missing focus-visible:opacity-100 pointer-coarse:opacity-100"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <button
          type="button"
          onClick={() => addListItem(def.key)}
          className="mt-1.5 -ml-1.5 inline-flex items-center gap-1.5 rounded-[var(--radius-control)] px-1.5 py-1 text-[14px] font-medium text-action hover:bg-action-soft"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add {def.itemNoun}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Readiness: one segment per section, in document order. */}
      <div className="rounded-[var(--radius-panel)] border border-rule bg-surface px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[16px] font-semibold text-ink">
              {openCount === 0
                ? "Every section is ready to share"
                : `${readyCount} of ${SECTIONS.length} sections ready to share`}
            </p>
            <p className="mt-0.5 text-[14px] text-graphite">
              {openCount === 0
                ? "Check the wording, then share it for sign-off."
                : `${openCount} still need${openCount === 1 ? "s" : ""} an answer from the client or a decision from you.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Mode" className="inline-flex rounded-[var(--radius-control)] border border-rule bg-sunk p-0.5">
              {[
                { on: true, label: "Edit", icon: PenLine },
                { on: false, label: "Preview", icon: Eye },
              ].map(({ on, label, icon: Icon }) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={editing === on}
                  onClick={() => setEditing(on)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] px-3 text-[14px] font-medium transition-colors",
                    editing === on ? "bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]" : "text-graphite hover:text-ink"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleCopyBrief}
              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-rule-strong bg-surface px-3 text-[14px] font-medium text-ink hover:bg-sunk"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy
            </button>
            <div className="inline-flex overflow-hidden rounded-[var(--radius-control)]">
              <button
                type="button"
                onClick={() => downloadTextFile(`${slug}.md`, formatBriefMarkdown(brief))}
                className="inline-flex h-9 items-center gap-1.5 bg-action px-3 text-[14px] font-semibold text-action-ink hover:bg-action-hover"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download .md
              </button>
              <button
                type="button"
                onClick={() => downloadTextFile(`${slug}.txt`, formatBriefText(brief))}
                aria-label="Download as plain text"
                className="inline-flex h-9 items-center border-l border-action-ink/25 bg-action px-2.5 text-[14px] font-semibold text-action-ink hover:bg-action-hover"
              >
                .txt
              </button>
            </div>
          </div>
        </div>

        <ol className="mt-4 grid grid-cols-11 gap-1" aria-label="Sections">
          {SECTIONS.map((def, i) => {
            const state = states[i];
            return (
              <li key={def.key}>
                <button
                  type="button"
                  onClick={() => jumpTo(def.key)}
                  title={`${i + 1}. ${def.title}: ${STATE_META[state].label}`}
                  aria-label={`${i + 1}. ${def.title}, ${STATE_META[state].label}`}
                  className={cn(
                    "brief-seg block h-2.5 w-full rounded-full transition-[transform,opacity] hover:scale-y-150",
                    state === "ready" && "bg-confirmed",
                    state === "edited" && "bg-action",
                    state === "open" && "brief-seg-open",
                    activeKey === def.key && "outline-2 outline-offset-2 outline-rule-strong"
                  )}
                />
              </li>
            );
          })}
        </ol>
        <p className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-graphite">
          {(Object.keys(STATE_META) as SectionState[]).map((s) => {
            const Icon = STATE_META[s].icon;
            return (
              <span key={s} className="inline-flex items-center gap-1.5">
                <Icon className={cn("h-3.5 w-3.5", STATE_META[s].ink)} aria-hidden="true" />
                {s === "ready" ? `From the request (${sourceWord})` : STATE_META[s].label}
              </span>
            );
          })}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start">
        {/* Outline */}
        <nav aria-label="Brief sections" className="sticky top-[76px] hidden lg:block">
          <ol className="space-y-px border-l border-rule">
            {SECTIONS.map((def, i) => {
              const state = states[i];
              const Icon = STATE_META[state].icon;
              const active = activeKey === def.key;
              return (
                <li key={def.key}>
                  <button
                    type="button"
                    onClick={() => jumpTo(def.key)}
                    aria-current={active ? "location" : undefined}
                    className={cn(
                      "-ml-px flex w-full items-center gap-2.5 border-l-2 py-1.5 pr-2 pl-3 text-left text-[14px] transition-colors",
                      active ? "border-ink font-semibold text-ink" : "border-transparent text-graphite hover:text-ink"
                    )}
                  >
                    <span className="w-4 shrink-0 text-right tabular-nums text-graphite">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{def.title}</span>
                    <Icon className={cn("h-3.5 w-3.5 shrink-0", STATE_META[state].ink)} aria-hidden="true" />
                    <span className="sr-only">, {STATE_META[state].label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* The document */}
        <article
          aria-label="Project brief"
          className={cn(
            "brief-doc rounded-[var(--radius-panel)] border border-rule bg-surface shadow-[0_1px_2px_rgb(26_31_43/0.04),0_12px_32px_-18px_rgb(26_31_43/0.22)]",
            !editing && "brief-doc-preview"
          )}
        >
          <header className="border-b border-rule px-5 pt-7 pb-6 sm:px-10 sm:pt-10">
            <p className="text-[14px] text-graphite">Project brief</p>
            {editing ? (
              <GrowingText
                id="brief-projectTitle"
                aria-label="Project title"
                value={brief.projectTitle.value}
                onChange={(e) => updateTextField("projectTitle", e.target.value)}
                placeholder="Untitled project"
                className="mt-1 font-serif-display text-[clamp(1.75rem,3.2vw,2.4rem)] leading-[1.15] font-medium tracking-[-0.01em]"
              />
            ) : (
              <h2 className="mt-1 font-serif-display text-[clamp(1.75rem,3.2vw,2.4rem)] leading-[1.15] font-medium tracking-[-0.01em] text-ink">
                {brief.projectTitle.value || "Untitled project"}
              </h2>
            )}
            {editing && brief.projectTitle.source === "user_edited" && brief.projectTitle.originalValue.trim() && (
              <button
                type="button"
                onClick={() => revertTextField("projectTitle")}
                className="mt-1 inline-flex items-center gap-1 rounded-[var(--radius-control)] px-1.5 py-0.5 text-[13px] font-medium text-graphite hover:bg-sunk hover:text-ink"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Undo my edit
              </button>
            )}
          </header>

          <div className="divide-y divide-rule">
            {SECTIONS.map((def, i) => {
              if (def.key === "projectTitle") return <span key={def.key} id={sectionId(def.key)} className="block scroll-mt-24" />;
              const state = states[i];
              const meta = STATE_META[state];
              const Icon = meta.icon;
              return (
                <section
                  key={def.key}
                  id={sectionId(def.key)}
                  aria-labelledby={`${sectionId(def.key)}-h`}
                  className="grid scroll-mt-24 gap-x-6 gap-y-2 px-5 py-6 sm:grid-cols-[2rem_minmax(0,1fr)] sm:px-10"
                >
                  <span className="hidden pt-0.5 font-serif-display text-[17px] text-graphite tabular-nums sm:block" aria-hidden="true">
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="mb-2 flex items-baseline justify-between gap-3">
                      <h3 id={`${sectionId(def.key)}-h`} className="text-[17px] font-semibold tracking-[-0.005em] text-ink">
                        {def.title}
                      </h3>
                      {editing && (
                        <span className={cn("inline-flex shrink-0 items-center gap-1 text-[13px] font-medium", meta.ink)}>
                          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          {state === "open" && def.key === "openDecisions"
                            ? `${brief.openDecisions.filter((d) => d.text.trim()).length} to settle`
                            : state === "ready"
                              ? `From the request`
                              : meta.label}
                        </span>
                      )}
                    </div>
                    {def.kind === "text" ? renderText(def) : renderList(def)}
                  </div>
                </section>
              );
            })}
          </div>

          {editing && (
            <p className="border-t border-rule px-5 py-4 text-[13px] text-graphite sm:px-10">
              Press Enter in a list to add the next item, and Backspace on an empty item to remove it. Changes save as you
              type.
            </p>
          )}
        </article>
      </div>
    </div>
  );
}

/** Open decisions arrive as "Topic: question". Show the topic as a lead-in when present. */
function ItemText({ text }: { text: string }) {
  const match = text.match(/^([^:]{3,60}):\s+([\s\S]+)$/);
  if (!match) return <>{text}</>;
  return (
    <>
      <span className="font-semibold">{match[1]}.</span> {match[2]}
    </>
  );
}
