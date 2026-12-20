/**
 * /account (protected): the logged-in user's details and the log-out button.
 *
 * Protection happens twice: proxy.ts redirects anonymous visitors early, and
 * requireUser() below checks again with the Supabase Auth server. The profile
 * query runs as the user, so Row Level Security returns only their own row.
 */
import type { Metadata } from "next";
import { Suspense } from "react";
import LogOutButton from "@/components/auth/LogOutButton";
import StateMessage from "@/components/StateMessage";
import { AUTH_UNAVAILABLE_MESSAGE, requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Your account", robots: { index: false, follow: false } };
}

export default function AccountPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-display font-semibold">Your account</h1>
      <Suspense
        fallback={
          <div role="status" aria-busy="true" className="h-40 animate-pulse bg-panel">
            <span className="sr-only">Loading your account…</span>
          </div>
        }
      >
        <AccountDetails />
      </Suspense>
    </div>
  );
}

async function AccountDetails() {
  const auth = await requireUser("/account");
  if (auth.status === "unavailable") return <StateMessage kind="error" title={AUTH_UNAVAILABLE_MESSAGE} />;
  const user = auth.user;
  const supabase = await createClient();
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("display_name, created_at")
    .eq("id", user.id)
    .maybeSingle();

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <StateMessage kind="error" title="Could not load your profile.">
          Your account works, but the profile details are temporarily unavailable.
        </StateMessage>
      )}
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 bg-panel p-6 sm:grid-cols-[10rem_1fr] sm:gap-y-4">
        <dt className="label-caps">Email</dt>
        <dd className="break-all font-medium">{user.email}</dd>
        <dt className="label-caps">Display name</dt>
        <dd className="font-medium">{profile?.display_name ?? <span className="text-muted">Not set</span>}</dd>
        {profile?.created_at && (
          <>
            <dt className="label-caps">Member since</dt>
            <dd className="font-medium">{formatDate(new Date(profile.created_at).getTime() / 1000)}</dd>
          </>
        )}
      </dl>
      <LogOutButton className="btn-secondary self-start" />
    </div>
  );
}
