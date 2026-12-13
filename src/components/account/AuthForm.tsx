"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { authClient, authErrorMessage, oauthErrorMessage } from "@/lib/auth/client";
import { refreshAccount, useAccount } from "@/lib/account/useAccount";
import { safeNext, TextInput } from "./AccountShell";

type Mode = "signin" | "signup";

const COPY: Record<Mode, { title: string; intro: string; submit: string; busy: string }> = {
  signin: {
    title: "Sign in to BriefReady",
    intro: "Your projects sync to your account, so they're there on any device.",
    submit: "Sign in",
    busy: "Signing in",
  },
  signup: {
    title: "Create your account",
    intro: "Optional. Without one, projects stay in this browser. With one, they're saved to your account and open on any device.",
    submit: "Create account",
    busy: "Creating account",
  },
};

export function AuthForm({ mode }: { mode: Mode }) {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const account = useAccount();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  // A failed Google sign-in comes back here with ?error=<code>.
  const [error, setError] = useState<string | null>(() => oauthErrorMessage(params.get("error")));
  const [notice, setNotice] = useState<string | null>(null);

  const copy = COPY[mode];
  const otherHref = `${mode === "signin" ? "/signup" : "/signin"}${next !== "/workspace" ? `?next=${encodeURIComponent(next)}` : ""}`;

  if (account.status === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 text-[15px] text-graphite">
        <Loader2 className="h-4 w-4 animate-spin text-action" aria-hidden="true" />
        Loading
      </p>
    );
  }

  if (account.status === "disabled") {
    return (
      <div>
        <h1 className="text-[26px] font-semibold tracking-[-0.01em] text-ink">Accounts aren&apos;t set up here</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-graphite">
          This BriefReady server runs without a database, so there&apos;s nothing to sign in to. Everything works without
          an account: your projects are saved in this browser.
        </p>
        <ButtonLink href="/workspace" className="mt-6">
          Open the workspace
        </ButtonLink>
      </div>
    );
  }

  if (account.status === "signed_in") {
    return (
      <div>
        <h1 className="text-[26px] font-semibold tracking-[-0.01em] text-ink">You&apos;re signed in</h1>
        <p className="mt-2 text-[15px] text-graphite">
          Signed in as <span className="font-semibold text-ink">{account.user.email}</span>.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <ButtonLink href={next}>Continue</ButtonLink>
          <ButtonLink href="/account" variant="secondary">
            Your account
          </ButtonLink>
        </div>
      </div>
    );
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === "signup" && password.length < 10) {
      setError("Use at least 10 characters for the password.");
      return;
    }
    setBusy(true);
    const trimmedEmail = email.trim();
    const result =
      mode === "signin"
        ? await authClient.signIn.email({ email: trimmedEmail, password })
        : await authClient.signUp.email({
            email: trimmedEmail,
            password,
            name: name.trim() || trimmedEmail.split("@")[0],
          });
    if (result.error) {
      setBusy(false);
      setError(authErrorMessage(result.error));
      return;
    }
    if (mode === "signup" && !result.data?.token) {
      // Email verification is on: no session until the link in the email is opened.
      setBusy(false);
      setNotice("Check your inbox for a link to confirm your email, then sign in.");
      return;
    }
    await refreshAccount();
    try {
      // The workspace opens the most recent project after a fresh sign-in.
      window.sessionStorage.setItem("briefready_open_recent", "1");
    } catch {
      // Storage blocked: the workspace opens as usual.
    }
    // A full navigation so the account pages don't linger in the page tree.
    window.location.assign(next);
  };

  const onGoogleSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      window.sessionStorage.setItem("briefready_open_recent", "1");
    } catch {
      // Storage blocked: the workspace opens as usual.
    }
    const result = await authClient.signIn.social({
      provider: "google",
      callbackURL: next,
      errorCallbackURL: `/${mode}${next !== "/workspace" ? `?next=${encodeURIComponent(next)}` : ""}`,
    });
    if (result?.error) {
      setBusy(false);
      setError(authErrorMessage(result.error));
    }
  };

  return (
    <div>
      <h1 className="text-[26px] font-semibold tracking-[-0.01em] text-ink">{copy.title}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-graphite">{copy.intro}</p>

      <div className="mt-8">
        <Button
          type="button"
          variant="secondary"
          className="w-full justify-center gap-2.5"
          disabled={busy}
          onClick={onGoogleSignIn}
        >
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          Continue with Google
        </Button>

        <div className="my-6 flex items-center gap-3 text-[14px] text-graphite">
          <span className="h-px flex-1 bg-rule" aria-hidden="true" />
          <span>or</span>
          <span className="h-px flex-1 bg-rule" aria-hidden="true" />
        </div>
      </div>

      <form onSubmit={onSubmit} className="space-y-4" noValidate={false}>
        {mode === "signup" && (
          <TextInput
            id="name"
            label="Your name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            hint="Optional. Shown on your account page."
          />
        )}
        <TextInput
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          maxLength={254}
        />
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="password" className="text-[14px] font-semibold text-ink">
              Password
            </label>
            {mode === "signin" && (
              <Link href="/forgot-password" className="text-[14px] font-medium text-action hover:underline">
                Forgot password?
              </Link>
            )}
          </div>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              required
              minLength={mode === "signup" ? 10 : undefined}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={mode === "signup" ? "password-hint" : undefined}
              className="w-full rounded-[var(--radius-control)] border border-rule-strong bg-surface py-2 pr-11 pl-3 text-[15px] text-ink transition-colors hover:border-graphite/60 focus:border-action focus:outline-none focus:ring-3 focus:ring-action-soft"
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute top-1/2 right-1 -translate-y-1/2 rounded-[var(--radius-control)] p-2 text-graphite hover:bg-sunk hover:text-ink"
            >
              {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
          {mode === "signup" && (
            <p id="password-hint" className="text-[14px] text-graphite">
              At least 10 characters. A few unrelated words make a strong one.
            </p>
          )}
        </div>

        {notice && (
          <p role="status" className="text-[14px] font-medium text-confirmed">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-[var(--radius-control)] border border-missing/40 bg-missing-fill/40 px-3 py-2 text-[14px] font-medium text-missing">
            {error}
          </p>
        )}

        <Button type="submit" loading={busy} className="w-full">
          {busy ? copy.busy : copy.submit}
        </Button>
      </form>

      <p className="mt-6 text-[14px] text-graphite">
        {mode === "signin" ? "No account yet? " : "Already have an account? "}
        <Link href={otherHref} className="font-semibold text-action hover:underline">
          {mode === "signin" ? "Create one" : "Sign in"}
        </Link>
      </p>
      {mode === "signup" && (
        <p className="mt-3 text-[13px] leading-relaxed text-graphite">
          By creating an account you agree to the{" "}
          <Link href="/terms" className="underline underline-offset-2 hover:text-ink">
            terms of use
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="underline underline-offset-2 hover:text-ink">
            privacy policy
          </Link>
          .
        </p>
      )}
    </div>
  );
}
