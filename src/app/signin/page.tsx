import { Suspense } from "react";
import type { Metadata } from "next";
import { AccountShell } from "@/components/account/AccountShell";
import { AuthForm } from "@/components/account/AuthForm";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false },
};

export default function SignInPage() {
  return (
    <AccountShell>
      <Suspense>
        <AuthForm mode="signin" />
      </Suspense>
    </AccountShell>
  );
}
