/**
 * /login: email + password log-in.
 * `?next=/wishlist` says where to go afterwards (checked by safeNextPath to
 * prevent open redirects); `?error=confirm` means a confirmation link failed;
 * `?signout=unconfirmed` means log-out worked on this device but Supabase did
 * not confirm it (see logOutAction).
 * Users who are already logged in are sent straight on. That decision uses
 * the authoritative checkUser() (audit M1): with the cheap cookie check, a
 * revoked session bounced between /login and /account forever.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import LogInForm from "@/components/auth/LogInForm";
import StateMessage from "@/components/StateMessage";
import { checkUser } from "@/lib/auth";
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
  const auth = await checkUser();
  if (auth.status === "logged-in") redirect(next);

  return (
    <>
      {auth.status === "unavailable" && (
        <StateMessage kind="error" title="The login service is not responding right now.">
          You can still try to log in, but it may fail until the service is back. Please try again in a minute.
        </StateMessage>
      )}
      {firstValue(params.signout) === "unconfirmed" && (
        <StateMessage kind="error" title="You are logged out on this device, but we could not confirm the sign-out with the login service.">
          Your session cookie was deleted from this browser. If you think someone copied your session, log in and out
          again later, or change your password to end every session.
        </StateMessage>
      )}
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
