/**
 * Decides WHERE the integration test may write, before it writes anything.
 * (Audit task M9: "isolate every write-capable test".)
 *
 * The integration test creates users, wishlist rows and price snapshots, so
 * it must never run against the real GameDeal project. This module is pure
 * (no network, no files): it takes the environment and returns either an
 * approved target or a refusal with a reason. It is unit-tested offline in
 * tests/integrationGuards.test.ts.
 *
 * A target is approved only when ALL of these hold:
 * 1. All four IT_* variables are set (from .env.integration, never .env.local).
 * 2. The URL is a hosted Supabase project (https://<ref>.supabase.co) or a
 *    local Supabase (http://127.0.0.1 or http://localhost).
 * 3. IT_DISPOSABLE_CONFIRM repeats the project ref ("local" for a local one),
 *    so pointing the test somewhere is always a deliberate, typed decision.
 * 4. It is not the app's own project (NEXT_PUBLIC_SUPABASE_URL in .env.local),
 *    and the publishable key is not the app's own key.
 * 5. Nothing ambiguous is set, such as the old APP_URL variable: the runner
 *    always starts its own app, configured only from this target.
 * Whether the keys really belong to that URL is checked afterwards with
 * read-only requests (see preflight in tests/supabase.integration.mjs), still before any write.
 */

export const REQUIRED_VARS = [
  "IT_SUPABASE_URL",
  "IT_SUPABASE_PUBLISHABLE_KEY",
  "IT_SUPABASE_SECRET_KEY",
  "IT_DISPOSABLE_CONFIRM",
];

/** Normalise a URL for comparison: lower-case, no trailing slash. */
export function normaliseUrl(value) {
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host}`.toLowerCase();
  } catch {
    return null;
  }
}

/** "abcd" for https://abcd.supabase.co, "local" for a local Supabase, else null. */
export function projectRefOf(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) return null;
  if (url.protocol === "https:" && /^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname)) {
    return url.hostname.split(".")[0];
  }
  if (url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost")) {
    return "local";
  }
  return null;
}

/**
 * @param {Record<string, string | undefined>} env  variables from .env.integration
 * @param {{ liveSupabaseUrl?: string | null, livePublishableKey?: string | null }} live
 *        the app's own project, read from .env.local (public values only)
 * @returns {{ ok: true, target: object } | { ok: false, reason: string }}
 */
export function resolveTarget(env, live = {}) {
  const refuse = (reason) => ({ ok: false, reason });

  // 5. Ambiguity: the old runner used APP_URL to test whatever app was running.
  if (env.APP_URL) {
    return refuse("APP_URL is set. The runner starts its own app for the disposable target; remove APP_URL.");
  }

  // 1. Missing values.
  const missing = REQUIRED_VARS.filter((name) => !env[name] || !env[name].trim());
  if (missing.length > 0) return refuse(`Missing ${missing.join(", ")} (copy .env.integration.example to .env.integration).`);

  const url = env.IT_SUPABASE_URL.trim();
  const publishableKey = env.IT_SUPABASE_PUBLISHABLE_KEY.trim();
  const secretKey = env.IT_SUPABASE_SECRET_KEY.trim();
  const confirm = env.IT_DISPOSABLE_CONFIRM.trim();

  // 2. Supported destinations only.
  const ref = projectRefOf(url);
  if (!ref) {
    return refuse("IT_SUPABASE_URL must be https://<project-ref>.supabase.co or a local http://127.0.0.1 / http://localhost URL, with no path.");
  }

  // 3. Deliberate confirmation.
  if (confirm !== ref) {
    return refuse(`IT_DISPOSABLE_CONFIRM must repeat the project ref of IT_SUPABASE_URL ("${ref}") to approve writes there.`);
  }

  // 4. Never the app's own project.
  if (live.liveSupabaseUrl && normaliseUrl(live.liveSupabaseUrl) === normaliseUrl(url)) {
    return refuse("IT_SUPABASE_URL is the app's own project from .env.local. Use a separate, disposable project.");
  }
  if (live.livePublishableKey && live.livePublishableKey.trim() === publishableKey) {
    return refuse("IT_SUPABASE_PUBLISHABLE_KEY is the app's own key from .env.local (keys and URL do not match).");
  }

  // Key formats (hosted projects use the new key types; local CLI may use JWT keys).
  const isLocal = ref === "local";
  if (!isLocal && !publishableKey.startsWith("sb_publishable_")) {
    return refuse("IT_SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_…).");
  }
  if (!isLocal && !secretKey.startsWith("sb_secret_")) {
    return refuse("IT_SUPABASE_SECRET_KEY must be a secret key (sb_secret_…).");
  }
  if (secretKey === publishableKey) {
    return refuse("IT_SUPABASE_SECRET_KEY and IT_SUPABASE_PUBLISHABLE_KEY are the same value.");
  }

  return { ok: true, target: { url, ref, publishableKey, secretKey } };
}

/**
 * Reads ONLY the two public values from .env.local text, so the runner can
 * refuse the live project without loading the live secret key.
 */
export function readLiveProject(envLocalText) {
  const pick = (name) => {
    const match = envLocalText.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*?)\\s*$`, "m"));
    return match ? match[1].replace(/^["']|["']$/g, "") : null;
  };
  return {
    liveSupabaseUrl: pick("NEXT_PUBLIC_SUPABASE_URL"),
    livePublishableKey: pick("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
  };
}
