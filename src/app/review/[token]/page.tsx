"use client";

import { Suspense, useEffect, useState } from "react";
import { clientFacingText } from "@/lib/share/client-text";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, CheckCheck, CircleAlert, CircleCheck, Clock, Loader2 } from "lucide-react";
import { ThemeSwitcher } from "@/components/theme/ThemeProvider";
import { Wordmark } from "@/components/landing/Wordmark";
import { Button, ButtonLink } from "@/components/ui/Button";
import { inputClasses } from "@/components/ui/Field";
import { cn } from "@/lib/cn";
import type { SharedReviewPayload } from "@/lib/share/store";

type ReviewStep = "answer" | "confirm" | "signoff" | "done";

function scrollBehavior(): ScrollBehavior {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

export default function ClientReviewPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-paper p-6">
          <div role="status" className="flex items-center gap-2 text-[15px] text-graphite">
            <Loader2 className="h-4 w-4 animate-spin text-action" aria-hidden="true" />
            Loading the brief
          </div>
        </main>
      }
    >
      <ClientReviewContent />
    </Suspense>
  );
}

function ClientReviewContent() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";

  const [data, setData] = useState<SharedReviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [clientName, setClientName] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [approvals, setApprovals] = useState<
    Record<string, "approved" | "changes_requested">
  >({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [step, setStep] = useState<ReviewStep>("answer");
  const [submitted, setSubmitted] = useState<"approved" | "changes_requested" | "saved" | null>(null);
  const [nameMissing, setNameMissing] = useState(false);
  // What the client had already settled when the page loaded, so a later round shows only what's new.
  const [settled, setSettled] = useState<{ answered: string[]; approved: string[]; changed: Record<string, string> }>({
    answered: [],
    approved: [],
    changed: {},
  });
  const draftKey = `briefready_review_draft_${token}`;

  // Keep unsent answers on this device, so closing the tab doesn't lose them.
  useEffect(() => {
    if (!data) return;
    try {
      window.localStorage.setItem(draftKey, JSON.stringify({ answers, approvals, notes }));
    } catch {
      /* storage blocked: answers live only in this tab */
    }
  }, [data, draftKey, answers, approvals, notes]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/share/${encodeURIComponent(token)}`);
        const json = await res.json();
        if (!res.ok) {
          if (!cancelled) setError(json?.error ?? "Unable to load review.");
          return;
        }
        if (!cancelled) {
          const loaded = json as SharedReviewPayload;
          const savedApprovals = loaded.clientApprovals ?? {};
          setData(loaded);
          setSettled({
            answered: Object.entries(loaded.clientAnswers ?? {}).filter(([, a]) => a.trim()).map(([id]) => id),
            approved: Object.entries(savedApprovals).filter(([, d]) => d === "approved").map(([id]) => id),
            changed: Object.fromEntries(
              Object.entries(savedApprovals)
                .filter(([, d]) => d === "changes_requested")
                .map(([id]) => [id, loaded.clientRequirementNotes?.[id]?.trim() ?? ""])
            ),
          });
          setAnswers(loaded.clientAnswers ?? {});
          // A requirement the client asked to change has been reworked since: it needs a fresh look.
          setApprovals(Object.fromEntries(Object.entries(savedApprovals).filter(([, d]) => d === "approved")));
          setNotes((json as SharedReviewPayload).clientRequirementNotes ?? {});
          try {
            const saved = JSON.parse(window.localStorage.getItem(`briefready_review_draft_${token}`) ?? "null");
            if (saved && typeof saved === "object") {
              setAnswers((prev) => ({ ...prev, ...(saved.answers ?? {}) }));
              setApprovals((prev) => ({ ...prev, ...(saved.approvals ?? {}) }));
              setNotes((prev) => ({ ...prev, ...(saved.notes ?? {}) }));
            }
          } catch {
            /* ignore a damaged draft */
          }
          if ((json as SharedReviewPayload).reviewerName) setClientName((json as SharedReviewPayload).reviewerName!);
        }
      } catch {
        if (!cancelled) setError("Network error while loading review.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const submitReview = async (
    overallStatus?: "approved" | "changes_requested"
  ) => {
    if (!data) return;
    if (!clientName.trim()) {
      setNameMissing(true);
      setStep("signoff");
      setTimeout(() => document.getElementById("client-name")?.focus(), 50);
      return;
    }
    setNameMissing(false);
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(token)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName: clientName.trim(),
          questionAnswers: answers,
          requirementApprovals: approvals,
          requirementNotes: Object.fromEntries(
            Object.entries(notes).map(([id, note]) => [id, approvals[id] === "changes_requested" ? note : ""])
          ),
          overallStatus,
          comment: comment.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback(json?.error ?? "Failed to submit review.");
        return;
      }
      setData(json as SharedReviewPayload);
      setComment("");
      setSubmitted(overallStatus ?? "saved");
      setStep("done");
      try {
        window.localStorage.removeItem(draftKey);
      } catch {
        /* nothing to clear */
      }
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
    } catch {
      setFeedback("Couldn't reach the server. Check your connection and try again; your answers are still here.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-paper p-6">
        <div role="status" className="flex items-center gap-2 text-[15px] text-graphite">
          <Loader2 className="h-4 w-4 animate-spin text-action" aria-hidden="true" />
          Loading the brief
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-paper p-6 text-center">
        <Wordmark />
        <h1 className="mt-8 text-[26px] font-semibold tracking-[-0.015em] text-ink">
          This review link isn&apos;t available
        </h1>
        <p className="mt-2 max-w-md text-[15px] text-graphite">
          {error ?? "The link may have expired, been revoked, or been mistyped."} Ask the person who
          sent it for a new one.
        </p>
        <ButtonLink href="/" variant="secondary" className="mt-6">
          Go to BriefReady
        </ButtonLink>
      </main>
    );
  }

  const statusLabel =
    data.status === "approved"
      ? "Approved"
      : data.status === "changes_requested"
        ? "Changes requested"
        : "Waiting for your review";
  const statusTone =
    data.status === "approved"
      ? "bg-confirmed-wash text-confirmed"
      : data.status === "changes_requested"
        ? "bg-unclear-wash text-unclear"
        : "bg-sunk text-graphite";
  const StatusIcon = data.status === "approved" ? CircleCheck : data.status === "changes_requested" ? CircleAlert : Clock;
  const questions = data.clarificationQuestions;
  const openQuestions = questions.filter((q) => !settled.answered.includes(q.id));
  const earlierQuestions = questions.filter((q) => settled.answered.includes(q.id));
  const followUp = earlierQuestions.length > 0 || settled.approved.length > 0 || Object.keys(settled.changed).length > 0;
  const openAnswered = openQuestions.filter((q) => (answers[q.id] ?? "").trim()).length;
  const toReview = data.requirements.filter((r) => !settled.approved.includes(r.id));
  const alreadyApproved = data.requirements.filter((r) => settled.approved.includes(r.id));
  const reviewedNow = toReview.filter((r) => approvals[r.id]).length;
  const answeredCount = questions.filter((q) => (answers[q.id] ?? "").trim()).length;
  const reviewedCount = data.requirements.filter((r) => approvals[r.id]).length;
  const changeCount = data.requirements.filter((r) => approvals[r.id] === "changes_requested").length;
  const approvedCount = reviewedCount - changeCount;
  const sectionClass = "rounded-xl border border-rule bg-surface p-5 sm:p-7";
  const steps: Array<{ id: ReviewStep; label: string; short: string }> = [
    ...(questions.length > 0 ? [{ id: "answer" as const, label: "Answer questions", short: "Answer" }] : []),
    { id: "confirm", label: "Confirm the scope", short: "Confirm" },
    { id: "signoff", label: "Sign off", short: "Sign off" },
  ];
  const current = step === "answer" && questions.length === 0 ? "confirm" : step;
  const stepIndex = steps.findIndex((s) => s.id === current);
  const goStep = (s: ReviewStep) => {
    setStep(s);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  };

  const requirementItem = (req: (typeof data.requirements)[number]) => {
                    const decision = approvals[req.id];
                    return (
                      <li key={req.id} className="grid gap-3 py-4 sm:grid-cols-[1fr_auto]">
                        <div className="min-w-0">
                          <h3 className="text-[16px] font-semibold text-ink">{clientFacingText(req.title)}</h3>
                          <p className="mt-1 text-[15px] text-graphite">{clientFacingText(req.description)}</p>
                          {req.id in settled.changed && (
                            <p className="mt-2 rounded-[var(--radius-control)] bg-unclear-wash px-2.5 py-1.5 text-[14px] text-ink">
                              You asked for a change{settled.changed[req.id] ? `: \u201c${settled.changed[req.id]}\u201d` : ""}. Check that it reads right now.
                            </p>
                          )}
                          {req.evidence && (
                            <details className="mt-2 text-[14px] text-graphite">
                              <summary className="cursor-pointer hover:text-ink">What you wrote</summary>
                              <blockquote className="mt-1.5 border-l-2 border-rule-strong pl-3">
                                <p className="font-serif-display text-[16px] leading-relaxed text-ink">“{req.evidence}”</p>
                              </blockquote>
                            </details>
                          )}
                        </div>
                        <div role="group" aria-label={`Decision for ${req.title}`} className="flex items-start gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            aria-pressed={decision === "approved"}
                            onClick={() => setApprovals((prev) => ({ ...prev, [req.id]: "approved" }))}
                            className={cn(
                              decision === "approved" && "border-confirmed/50 bg-confirmed-wash text-confirmed hover:bg-confirmed-wash"
                            )}
                          >
                            {decision === "approved" && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                            Looks right
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            aria-pressed={decision === "changes_requested"}
                            onClick={() => setApprovals((prev) => ({ ...prev, [req.id]: "changes_requested" }))}
                            className={cn(
                              decision === "changes_requested" && "border-unclear/50 bg-unclear-wash text-unclear hover:bg-unclear-wash"
                            )}
                          >
                            Needs a change
                          </Button>
                        </div>
                        {decision === "changes_requested" && (
                          <div className="fade-in sm:col-span-2">
                            <label htmlFor={`note-${req.id}`} className="block text-[14px] font-medium text-ink">
                              What should change?
                            </label>
                            <textarea
                              id={`note-${req.id}`}
                              rows={2}
                              value={notes[req.id] ?? ""}
                              onChange={(e) => setNotes((prev) => ({ ...prev, [req.id]: e.target.value }))}
                              placeholder="For example: we need four pages, not three"
                              className={cn(inputClasses, "mt-1.5 min-h-[64px] resize-y py-2.5 placeholder:text-graphite")}
                            />
                          </div>
                        )}
                      </li>
                    );
                  };

  const questionItem = (q: (typeof questions)[number], idx: number) => (
    <li key={q.id}>
                      <label htmlFor={`answer-${q.id}`} className="flex gap-3 text-[17px] font-semibold text-ink">
                        <span className="text-graphite tabular-nums">{idx + 1}.</span>
                        <span>{clientFacingText(q.question)}</span>
                      </label>
                      <p className="mt-1 pl-7 text-[15px] text-graphite">{clientFacingText(q.whyItMatters)}</p>
                      <div className="mt-3 pl-7">
                        {q.answerOptions && q.answerOptions.length > 0 && (
                          <div className="mb-2.5 flex flex-wrap gap-2" role="group" aria-label="Suggested answers">
                            {q.answerOptions.map((opt) => {
                              const picked = (answers[q.id] ?? "") === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  aria-pressed={picked}
                                  onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: picked ? "" : opt }))}
                                  className={cn(
                                    "rounded-full border px-3 py-1.5 text-[15px] font-medium transition-colors",
                                    picked ? "border-action bg-action-soft text-action" : "border-rule-strong text-ink hover:bg-sunk"
                                  )}
                                >
                                  {picked && <Check className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />}
                                  {clientFacingText(opt)}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <textarea
                          id={`answer-${q.id}`}
                          rows={2}
                          value={answers[q.id] ?? ""}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                          placeholder={q.answerOptions?.length ? "Or write your own answer" : "Your answer"}
                          className={cn(inputClasses, "min-h-[72px] resize-y py-2.5 placeholder:text-graphite")}
                        />
                      </div>
                    </li>
  );

  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-rule bg-surface">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-3 px-5 sm:px-8">
          <Link href="/" aria-label="BriefReady home" className="rounded-md">
            <Wordmark className="text-[20px]" />
          </Link>
          <ThemeSwitcher compact />
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-5 py-10 sm:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[14px] font-medium text-graphite">Client review</p>
            <h1 className="mt-1 text-[33px] leading-tight font-semibold tracking-[-0.02em] text-ink">
              {data.projectName}
            </h1>
          </div>
          <span
            className={cn(
              "inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-[14px] font-semibold",
              statusTone,
            )}
          >
            <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {statusLabel}
          </span>
        </div>

        {current === "done" ? (
          <section aria-labelledby="done-heading" className={cn(sectionClass, "text-center")}>
            <CircleCheck className="mx-auto h-10 w-10 text-confirmed" aria-hidden="true" />
            <h2 id="done-heading" className="mt-3 text-[24px] font-semibold text-ink">
              {submitted === "approved"
                ? `Thanks${clientName.trim() ? `, ${clientName.trim()}` : ""}. You approved the brief.`
                : submitted === "changes_requested"
                  ? `Thanks${clientName.trim() ? `, ${clientName.trim()}` : ""}. Your change requests were sent.`
                  : `Thanks${clientName.trim() ? `, ${clientName.trim()}` : ""}. Your answers were saved.`}
            </h2>
            <p className="mx-auto mt-2 max-w-[52ch] text-[16px] leading-relaxed text-graphite">
              {submitted === "approved"
                ? "The team can now plan and quote against this scope. You'll hear from them about next steps."
                : submitted === "changes_requested"
                  ? "The team will update the brief and send it back. This link will show the new version."
                  : "Come back to this link any time to finish. Nothing is final until you sign off."}
            </p>
            <dl className="mx-auto mt-5 grid max-w-md grid-cols-3 gap-2 text-[14px]">
              <div className="rounded-[var(--radius-control)] bg-sunk p-2.5">
                <dt className="text-graphite">Answered</dt>
                <dd className="font-semibold tabular-nums text-ink">
                  {answeredCount} of {questions.length}
                </dd>
              </div>
              <div className="rounded-[var(--radius-control)] bg-sunk p-2.5">
                <dt className="text-graphite">Approved</dt>
                <dd className="font-semibold tabular-nums text-ink">{approvedCount}</dd>
              </div>
              <div className="rounded-[var(--radius-control)] bg-sunk p-2.5">
                <dt className="text-graphite">Changes</dt>
                <dd className="font-semibold tabular-nums text-ink">{changeCount}</dd>
              </div>
            </dl>
            <Button variant="secondary" className="mt-6" onClick={() => goStep(steps[0].id)}>
              Edit my responses
            </Button>
          </section>
        ) : (
          <>
            <nav
              aria-label="Review steps"
              className="sticky top-0 z-20 -mx-5 border-b border-rule bg-paper/95 px-5 pt-2 pb-3 backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none"
            >
              <ol className="grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
                {steps.map((s, i) => {
                  // A check means the step is actually finished, not just passed over.
                  const done =
                    i < stepIndex &&
                    (s.id === "answer"
                      ? openAnswered === openQuestions.length
                      : s.id === "confirm"
                        ? data.requirements.length > 0 && reviewedNow === toReview.length
                        : false);
                  const active = i === stepIndex;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => goStep(s.id)}
                        aria-current={active ? "step" : undefined}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-[var(--radius-control)] border-t-[3px] pt-2 text-left text-[14px] font-medium sm:text-[15px]",
                          active ? "border-ink text-ink" : done ? "border-confirmed text-ink" : "border-rule text-graphite hover:text-ink"
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold tabular-nums",
                            done ? "bg-confirmed-wash text-confirmed" : active ? "bg-ink text-paper" : "bg-sunk text-graphite"
                          )}
                        >
                          {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                        </span>
                        <span className="truncate sm:hidden">{s.short}</span>
                        <span className="hidden truncate sm:inline">{s.label}</span>
                        {done && <span className="sr-only"> (done)</span>}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>

            {current === "answer" && (
              <section aria-labelledby="questions-heading" className={sectionClass}>
                <p className="max-w-[65ch] text-[16px] leading-relaxed text-graphite">
                  {data.projectDescription || data.brief?.projectOverview.value || ""}
                </p>
                <h2 id="questions-heading" className="mt-6 text-[21px] font-semibold text-ink">
                  {followUp ? "A few more questions" : "A few questions first"}
                </h2>
                <p className="mt-1 text-[15px] text-graphite">
                  {followUp
                    ? "Your answers and changes raised these. Pick an answer or write your own; short is fine."
                    : "These weren\u2019t clear from your message. Pick an answer or write your own; short is fine. Skip any you\u2019re not sure about."}
                </p>
                <p className="mt-2 text-[14px] font-medium tabular-nums text-ink">
                  {openAnswered} of {openQuestions.length} {followUp ? "new " : ""}answered
                </p>
                {openQuestions.length > 0 ? (
                  <ol className="mt-5 space-y-7">{openQuestions.map((q, idx) => questionItem(q, idx))}</ol>
                ) : (
                  <p className="mt-5 rounded-[var(--radius-control)] bg-sunk p-3 text-[15px] text-ink">
                    No new questions. Thanks for answering them all.
                  </p>
                )}
                {earlierQuestions.length > 0 && (
                  <details className="mt-7 border-t border-rule pt-4">
                    <summary className="cursor-pointer text-[15px] font-medium text-graphite hover:text-ink">
                      Your earlier answers ({earlierQuestions.length})
                    </summary>
                    <ol className="mt-5 space-y-7">{earlierQuestions.map((q, idx) => questionItem(q, idx))}</ol>
                  </details>
                )}
                <div className="mt-7 flex flex-wrap items-center gap-3 border-t border-rule pt-5">
                  <Button onClick={() => goStep("confirm")}>
                    Next: confirm the scope
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <p className="text-[14px] text-graphite">Your answers are kept on this device until you send them.</p>
                </div>
              </section>
            )}

            {current === "confirm" && (
              <section aria-labelledby="requirements-heading" className={sectionClass}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 id="requirements-heading" className="text-[21px] font-semibold text-ink">
                      Is this what you asked for?
                    </h2>
                    <p className="mt-1 max-w-[60ch] text-[15px] text-graphite">
                      Approve everything that&apos;s right, then mark only what needs to change.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setApprovals((prev) =>
                        Object.fromEntries(
                          data.requirements.map((r) => [r.id, prev[r.id] === "changes_requested" ? "changes_requested" : "approved"])
                        )
                      )
                    }
                  >
                    <CheckCheck className="h-4 w-4" aria-hidden="true" />
                    Approve all{changeCount > 0 ? " others" : ""}
                  </Button>
                </div>
                <p className="mt-3 text-[14px] font-medium tabular-nums text-ink">
                  {reviewedNow} of {toReview.length} {followUp ? "left to " : ""}reviewed
                  {changeCount > 0 && <span className="text-unclear"> · {changeCount} to change</span>}
                </p>
                {toReview.length > 0 ? (
                  <ul className="mt-4 divide-y divide-rule border-t border-rule">{toReview.map((req) => requirementItem(req))}</ul>
                ) : (
                  <p className="mt-4 rounded-[var(--radius-control)] bg-sunk p-3 text-[15px] text-ink">Everything here is approved.</p>
                )}
                {alreadyApproved.length > 0 && (
                  <details className="mt-6 border-t border-rule pt-4">
                    <summary className="cursor-pointer text-[15px] font-medium text-graphite hover:text-ink">
                      Already approved ({alreadyApproved.length})
                    </summary>
                    <ul className="mt-2 divide-y divide-rule">{alreadyApproved.map((req) => requirementItem(req))}</ul>
                  </details>
                )}
                <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-rule pt-5">
                  {questions.length > 0 && (
                    <Button variant="quiet" onClick={() => goStep("answer")}>
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      Back
                    </Button>
                  )}
                  <Button onClick={() => goStep("signoff")}>
                    Next: sign off
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  {reviewedNow < toReview.length && (
                    <p className="text-[14px] text-graphite">
                      {toReview.length - reviewedNow} not reviewed yet. They stay open.
                    </p>
                  )}
                </div>
              </section>
            )}

            {current === "signoff" && (
              <section aria-labelledby="signoff-heading" className={sectionClass}>
                <h2 id="signoff-heading" className="text-[21px] font-semibold text-ink">
                  Sign off
                </h2>
                <ul className="mt-3 space-y-1.5 text-[15px] text-ink">
                  <li>
                    <span className="tabular-nums">{answeredCount}</span> of {questions.length} questions answered
                  </li>
                  <li>
                    <span className="tabular-nums">{approvedCount}</span> requirement{approvedCount === 1 ? "" : "s"} approved
                    {changeCount > 0 && (
                      <>
                        , <span className="font-semibold text-unclear">{changeCount} to change</span>
                      </>
                    )}
                  </li>
                </ul>
                <label htmlFor="client-name" className="mt-6 block text-[15px] font-medium text-ink">
                  Your name <span className="text-graphite">(required)</span>
                </label>
                <input
                  id="client-name"
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  autoComplete="name"
                  required
                  aria-invalid={nameMissing || undefined}
                  aria-describedby={nameMissing ? "client-name-error" : undefined}
                  maxLength={120}
                  className={cn(inputClasses, "mt-1.5 max-w-xs")}
                />
                {nameMissing && (
                  <p id="client-name-error" className="mt-1.5 text-[14px] font-medium text-missing">
                    Add your name so the team knows who signed off.
                  </p>
                )}
                <label htmlFor="review-comment" className="mt-5 block text-[15px] font-medium text-ink">
                  Anything else? <span className="font-normal text-graphite">(optional)</span>
                </label>
                <textarea
                  id="review-comment"
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Scope notes, deadlines, people to loop in"
                  className={cn(inputClasses, "mt-1.5 min-h-[96px] resize-y py-2.5 placeholder:text-graphite")}
                />
                {feedback && (
                  <p role="alert" className="mt-3 text-[14px] font-medium text-missing">
                    {feedback}
                  </p>
                )}
                <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-rule pt-5">
                  <Button variant="quiet" onClick={() => goStep("confirm")}>
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back
                  </Button>
                  {changeCount > 0 ? (
                    <Button disabled={submitting} loading={submitting} onClick={() => submitReview("changes_requested")}>
                      Send {changeCount} change request{changeCount === 1 ? "" : "s"}
                    </Button>
                  ) : (
                    <Button disabled={submitting} loading={submitting} onClick={() => submitReview("approved")}>
                      Approve the brief
                    </Button>
                  )}
                  {changeCount === 0 && (
                    <Button variant="secondary" disabled={submitting} onClick={() => submitReview("changes_requested")}>
                      Request changes instead
                    </Button>
                  )}
                  <Button variant="quiet" disabled={submitting} onClick={() => submitReview()}>
                    Save answers only
                  </Button>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
