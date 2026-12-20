"use server";

/**
 * Server Actions for sign-up, log-in and log-out.
 *
 * Why Server Actions (and not a client-side Supabase call)?
 * - The password goes from the form straight to our server and on to
 *   Supabase; no auth code or keys need to run in the browser.
 * - Next.js only accepts Server Actions as POST requests whose Origin header
 *   matches the site, which protects against CSRF; Supabase session cookies
 *   are also SameSite=Lax.
 * - Forms work even before JavaScript has loaded (progressive enhancement).
 * All input is validated with zod before it is sent to Supabase.
 * Log-in and sign-up are rate limited per IP address (lib/requestLimits.ts).
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { allowRequest, RATE_LIMIT_MESSAGE } from "@/lib/requestLimits";
import { getSiteUrl, getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { logInSchema, safeNextPath, signUpSchema } from "@/lib/validation";

export type AuthFormState = {
  status: "idle" | "error" | "check-email";
  message?: string;
  fieldErrors?: { email?: string; password?: string; displayName?: string };
  email?: string;
};

const NOT_CONFIGURED: AuthFormState = {
  status: "error",
  message: "Accounts are not available: Supabase is not configured on this server.",
};

/** zod errors → { field: "first message" } for showing under each input. */
function fieldErrorsFrom(error: z.ZodError): AuthFormState["fieldErrors"] {
  const fields = z.flattenError(error).fieldErrors as Record<string, string[] | undefined>;
  return {
    email: fields.email?.[0],
    password: fields.password?.[0],
    displayName: fields.displayName?.[0],
  };
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function signUpAction(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  if (!getSupabaseConfig()) return NOT_CONFIGURED;
  if (!(await allowRequest("auth"))) return { status: "error", message: RATE_LIMIT_MESSAGE };

  const parsed = signUpSchema.safeParse({
    email: text(formData, "email"),
    password: text(formData, "password"),
    displayName: text(formData, "displayName"),
  });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsFrom(parsed.error) };

  const { email, password, displayName } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      // Where the link in the confirmation email should lead.
      emailRedirectTo: `${getSiteUrl()}/auth/confirm?next=/account`,
      // Stored in auth.users.raw_user_meta_data; the database trigger copies
      // it into public.profiles.display_name.
      data: displayName ? { display_name: displayName } : {},
    },
  });

  if (error) {
    if (error.code === "weak_password") {
      return { status: "error", fieldErrors: { password: "Choose a stronger password." } };
    }
    if (error.status === 429) {
      return { status: "error", message: "Too many attempts. Please wait a few minutes and try again." };
    }
    console.error("Sign-up failed", error.code, error.message);
    return { status: "error", message: "Could not create the account. If you already have one, log in instead." };
  }

  // If email confirmation is switched off in Supabase, the user is logged in at once.
  if (data.session) redirect("/account");

  // Same answer whether or not the email was already registered, so the form
  // cannot be used to find out who has an account (user enumeration).
  return { status: "check-email", email };
}

export async function logInAction(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  if (!getSupabaseConfig()) return NOT_CONFIGURED;
  if (!(await allowRequest("auth"))) return { status: "error", message: RATE_LIMIT_MESSAGE };

  const parsed = logInSchema.safeParse({
    email: text(formData, "email"),
    password: text(formData, "password"),
  });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsFrom(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    if (error.code === "email_not_confirmed") {
      return { status: "error", message: "Please confirm your email first: open the link we sent to your inbox." };
    }
    if (error.status === 429) {
      return { status: "error", message: "Too many attempts. Please wait a few minutes and try again." };
    }
    // One message for "no such user" and "wrong password" (no user enumeration).
    return { status: "error", message: "Email or password is incorrect." };
  }

  // Supabase has now set the session cookies on this response.
  redirect(safeNextPath(text(formData, "next")));
}

/**
 * Log out has two parts with different owners (audit task L1):
 * 1. Local: delete this browser's session cookies. We control this, so it
 *    always happens, even when Supabase cannot be reached.
 * 2. Remote: ask Supabase to revoke the session's refresh token, so a copied
 *    cookie stops working too. This needs the network and can fail.
 * If part 2 fails, the user is told honestly: logged out here, but the
 * server-side sign-out was not confirmed.
 * "local" scope = this device only; the user's other devices stay logged in.
 */
export async function logOutAction(): Promise<void> {
  let remoteConfirmed = true;
  if (getSupabaseConfig()) {
    const supabase = await createClient();
    // supabase-js deletes the local session first, then calls Supabase.
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) {
      remoteConfirmed = false;
      console.error("Log out: Supabase did not confirm the sign-out", error.status ?? error.name);
      // Make sure part 1 happened whatever the reason for the error.
      const cookieStore = await cookies();
      for (const { name } of cookieStore.getAll()) {
        if (name.startsWith("sb-") && name.includes("auth-token")) cookieStore.delete(name);
      }
    }
  }
  redirect(remoteConfirmed ? "/" : "/login?signout=unconfirmed");
}
