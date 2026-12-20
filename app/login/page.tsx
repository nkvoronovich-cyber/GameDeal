/**
 * /login: email + password log-in.
 * `?next=/wishlist` says where to go afterwards (checked by safeNextPath to
 * prevent open redirects); `?error=confirm` means a confirmation link failed.
 * Users who are already logged in are sent straight on.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import LogInForm from "@/components/auth/LogInForm";
import StateMessage from "@/components/StateMessage";
import { getSessionEmail } from "@/lib/auth";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { firstValue, safeNextPath } from "@/lib/validation";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Log in",
    description: "Log in to GameDeal to manage your wishlist and target prices.",
    robots: { index: false, follow: true },
  };
}

export default function LogInPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-4">
      <h1 className="text-display font-semibold">Log in</h1>
      <Suspense fallback={<p className="text-muted">Loading…</p>}>
        <LogInContent searchParams={searchParams} />
      </Suspense>
      <p className="text-caption text-muted">
        No account yet?{" "}
        <Link href="/signup" className="link">
          Sign up
        </Link>
      </p>
    </div>
  );
}

async function LogInContent({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const params = await searchParams;
  const next = safeNextPath(firstValue(params.next));

  if (!getSupabaseConfig()) {
    return <StateMessage kind="error" title="Accounts are not available: Supabase is not configured on this server." />;
  }
  if ((await getSessionEmail()) !== null) redirect(next);

  return (
    <>
      {firstValue(params.error) === "confirm" && (
        <StateMessage kind="error" title="That confirmation link is invalid or has expired.">
          Links can be used once and expire after a while. Try logging in; if your email is not confirmed yet, sign up
          again to get a new link.
        </StateMessage>
      )}
      <LogInForm next={next} />
    </>
  );
}
