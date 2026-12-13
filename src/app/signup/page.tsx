import { Suspense } from "react";
import type { Metadata } from "next";
import { AccountShell } from "@/components/account/AccountShell";
import { AuthForm } from "@/components/account/AuthForm";

export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false },
};

export default function SignUpPage() {
  return (
    <AccountShell>
      <Suspense>
        <AuthForm mode="signup" />
      </Suspense>
    </AccountShell>
  );
}
