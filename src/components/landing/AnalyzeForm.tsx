"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TO_WORKSPACE } from "@/lib/view-transitions";
import { Button } from "@/components/ui/Button";
import { TextAreaField } from "@/components/ui/Field";
import { SAMPLE_BAKERY_REQUEST } from "@/lib/sample-request";
import { MAX_REQUEST_LENGTH } from "@/lib/schemas/analysis";

const PREFILL_KEY = "briefready_prefill_request";
const MAX_CHARS = MAX_REQUEST_LENGTH;

function tooLongMessage(length: number): string {
  return `This message is ${(length - MAX_CHARS).toLocaleString()} characters over the ${MAX_CHARS.toLocaleString()} limit. Trim signatures or quoted replies, or split it.`;
}

/** Paste a client message and hand it to the workspace for analysis. */
export function AnalyzeForm({ id, rows = 5 }: { id: string; rows?: number }) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Pending only while the navigation runs, so the button is ready again if you come back.
  const [submitting, startOpening] = useTransition();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) {
      setError("Paste a client message first, or use the sample.");
      textareaRef.current?.focus();
      return;
    }
    if (value.length > MAX_CHARS) {
      setError(tooLongMessage(value.length));
      textareaRef.current?.focus();
      return;
    }
    try {
      window.sessionStorage.setItem(PREFILL_KEY, value);
    } catch {
      // Storage can be blocked; the workspace still opens.
    }
    startOpening(() => router.push("/workspace", { transitionTypes: TO_WORKSPACE }));
  };

  const useSample = () => {
    setText(SAMPLE_BAKERY_REQUEST);
    setError(null);
    textareaRef.current?.focus();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
      <TextAreaField
        ref={textareaRef}
        id={id}
        label="Client message"
        rows={rows}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (error) setError(null);
        }}
        placeholder="Paste the email, chat thread or call notes here"
        aria-invalid={error ? true : undefined}
        hint={
          error ? (
            <span className="text-missing">{error}</span>
          ) : text.length > MAX_CHARS ? (
            // Long pastes are kept whole rather than silently cut; say what to do instead.
            <span className="text-missing">{tooLongMessage(text.length)}</span>
          ) : (
            `Up to ${MAX_CHARS.toLocaleString()} characters.`
          )
        }
        meta={text.length > 0 ? `${text.length.toLocaleString()} / ${MAX_CHARS.toLocaleString()}` : undefined}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="lg" loading={submitting}>
          Analyze this message
        </Button>
        <Button variant="quiet" size="lg" onClick={useSample}>
          Use a sample message
        </Button>
      </div>
    </form>
  );
}
