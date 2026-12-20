/**
 * /signup: create an account with email + password. Supabase sends a
 * confirmation email; the account works after the link is opened
 * (handled by app/auth/confirm/route.ts).
 */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import SignUpForm from "@/components/auth/SignUpForm";
import StateMessage from "@/components/StateMessage";
import { checkUser } from "@/lib/auth";
import { getSupabaseConfig } from "@/lib/supabase/config";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Sign up",
    description: "Create a free GameDeal account to keep a wishlist of games and target prices.",
    robots: { index: false, follow: true },
  };
}

export default function SignUpPage() {
  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-4">
      <h1 className="text-display font-semibold">Create your account</h1>
      <p className="max-w-prose text-muted">
        Keep a wishlist of games and get told when they reach your target price.
      </p>
      <Suspense fallback={<p className="text-muted">Loading…</p>}>
        <SignUpContent />
      </Suspense>
      <p className="text-caption text-muted">
        Already have an account?{" "}
        <Link href="/login" className="link">
          Log in
        </Link>
      </p>
    </div>
  );
}

async function SignUpContent() {
  await connection(); // decide at request time, not at build time
  if (!getSupabaseConfig()) {
    return <StateMessage kind="error" title="Accounts are not available: Supabase is not configured on this server." />;
  }
  // Authoritative check (audit M1): only a confirmed session skips the form,
  // so a revoked or unverifiable session can still reach sign-up.
  if ((await checkUser()).status === "logged-in") redirect("/account");
  return <SignUpForm />;
}
