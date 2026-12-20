/**
 * Runs before every page request (Next.js 16 renamed "middleware" to "proxy").
 * All the logic is in lib/supabase/proxy.ts; this file only wires it up and
 * says which URLs it should run for.
 */
import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Skip static files and images: they never need a session, and running the
  // proxy for them would only slow the site down.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
