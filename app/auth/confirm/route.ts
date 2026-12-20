/**
 * GET /auth/confirm: the link in the sign-up confirmation email lands here.
 *
 * Two link formats are supported:
 * 1. `?token_hash=...&type=email` (recommended email template, see
 *    DATABASE.md): verified with verifyOtp(). Works even if the user opens
 *    the email on a different device or browser than the one used to sign up.
 * 2. `?code=...` (Supabase's default template, PKCE flow): exchanged with
 *    exchangeCodeForSession(). Only works in the same browser that signed up,
 *    because it needs a secret "code verifier" cookie set at sign-up.
 * On success the user is logged in (session cookies set) and redirected.
 * Next.js copies the cookies set through cookies() onto the redirect; the
 * response is marked private/no-store so no cache can keep it (audit L1).
 */
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { NO_STORE } from "@/lib/supabase/proxy";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/validation";

const otpTypeSchema = z.enum(["signup", "email", "invite", "magiclink", "recovery", "email_change"]);
const tokenSchema = z.string().min(1).max(500);

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNextPath(params.get("next"));
  const failure = new URL("/login?error=confirm", request.url);

  if (!getSupabaseConfig()) return noStore(NextResponse.redirect(failure));

  const supabase = await createClient();
  const tokenHash = tokenSchema.safeParse(params.get("token_hash"));
  const type = otpTypeSchema.safeParse(params.get("type"));
  const code = tokenSchema.safeParse(params.get("code"));

  let confirmed = false;
  if (tokenHash.success && type.success) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash.data, type: type.data });
    confirmed = !error;
  } else if (code.success) {
    const { error } = await supabase.auth.exchangeCodeForSession(code.data);
    confirmed = !error;
  }

  return noStore(NextResponse.redirect(confirmed ? new URL(next, request.url) : failure));
}

function noStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", NO_STORE);
  return response;
}
