/**
 * Integration test: real Supabase (a DISPOSABLE project only) + the real app
 * + a local CheapShark stand-in with fixed prices. (Audit task M9.)
 *
 *   npm run test:integration            full run against .env.integration
 *   npm run test:offline-app            app + fixtures only, Supabase off, no writes anywhere
 *   ... -- --simulate-cleanup-failure   prove that leftover test data fails the run
 *   ... -- --env <file>                 use another settings file (default .env.integration)
 *
 * Order of events, and why:
 * 1. DECIDE the target with no network at all (tests/integration/target.mjs).
 *    It must be a separate project, confirmed by typing its ref. Only the
 *    two PUBLIC values of .env.local are read, to recognise the live project.
 * 2. PREFLIGHT with read-only requests: do the keys belong to that URL, are
 *    the tables there, and does the project hold only this test's accounts?
 * 3. Only then START a private copy of the app (tests/integration/app.mjs) and
 *    the fixture server (tests/integration/fixtures.mjs), and run the checks.
 * 4. CLEAN UP and COUNT what is left (tests/integration/cleanup.mjs). Any
 *    leftover makes the run fail. Exit codes: 0 pass, 1 fail, 2 refused.
 *
 * Passwords are random and never printed; cookies and keys are never printed.
 */
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { randomBytes, randomInt } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { startApp } from "./integration/app.mjs";
import { startAuthProxy } from "./integration/authProxy.mjs";
import { cleanUp, supabaseCleanupAdapter } from "./integration/cleanup.mjs";
import { makeCatalogue, startFixtureServer } from "./integration/fixtures.mjs";
import { readLiveProject, resolveTarget } from "./integration/target.mjs";

const args = process.argv.slice(2);
const OFFLINE = args.includes("--offline");
const SIMULATE_CLEANUP_FAILURE = args.includes("--simulate-cleanup-failure");
const envFile = args.includes("--env") ? args[args.indexOf("--env") + 1] : ".env.integration";

const TEST_EMAIL = /^gamedeal-it-\d+-[a-z]+@example\.com$/;
const results = [];

/* ----------------------------------------------------------- helpers --- */

function record(id, name, ok, detail = "") {
  results.push({ id, name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id.padEnd(4)} ${name}${detail ? `  (${detail})` : ""}`);
}

async function check(id, name, fn) {
  try {
    const detail = await fn();
    record(id, name, true, typeof detail === "string" ? detail : "");
  } catch (error) {
    record(id, name, false, error instanceof Error ? error.message : String(error));
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

/* ------------------------------------- effective rights (audit L2) --- */

const NO_ROW = "00000000-0000-4000-8000-000000000000"; // no row ever has this id

/**
 * The requests that ask the database what a role may do, table by table.
 * None of them can change data: updates and deletes match no row, and every
 * insert carries a value that breaks a CHECK constraint (game_id "x",
 * negative price, empty display name). Postgres checks the privilege before
 * the constraint, so "permission denied" means the role lacks the right, and
 * a constraint error means the right exists but the row was invalid.
 */
const PROBES = {
  profiles: (c) => ({
    select: c.from("profiles").select("*").limit(1),
    insert: c.from("profiles").insert({ id: NO_ROW, display_name: "" }),
    "update(display_name)": c.from("profiles").update({ display_name: "probe" }).eq("id", NO_ROW),
    "update(created_at)": c.from("profiles").update({ created_at: new Date().toISOString() }).eq("id", NO_ROW),
    delete: c.from("profiles").delete().eq("id", NO_ROW),
  }),
  wishlist_items: (c) => ({
    select: c.from("wishlist_items").select("*").limit(1),
    insert: c.from("wishlist_items").insert({ game_id: "x", title: "probe" }),
    "insert(id)": c.from("wishlist_items").insert({ id: NO_ROW, game_id: "x", title: "probe" }),
    "insert(user_id)": c.from("wishlist_items").insert({ user_id: NO_ROW, game_id: "x", title: "probe" }),
    "insert(created_at)": c.from("wishlist_items").insert({ created_at: "2000-01-01T00:00:00Z", game_id: "x", title: "probe" }),
    "update(target_price)": c.from("wishlist_items").update({ target_price: 1 }).eq("id", NO_ROW),
    "update(title)": c.from("wishlist_items").update({ title: "probe" }).eq("id", NO_ROW),
    delete: c.from("wishlist_items").delete().eq("id", NO_ROW),
  }),
  price_snapshots: (c) => ({
    select: c.from("price_snapshots").select("*").limit(1),
    insert: c.from("price_snapshots").insert({ game_id: "x", best_price: -1, store_id: "x" }),
    update: c.from("price_snapshots").update({ best_price: 0 }).eq("id", -1),
    delete: c.from("price_snapshots").delete().eq("id", -1),
  }),
};

/**
 * Runs every probe for one client and returns "table: right, right" lines.
 * A probe whose answer is neither "permission denied" nor success / a
 * constraint error (class 23) is reported as "?code" so it fails the check.
 */
async function capabilities(client) {
  const lines = [];
  for (const [table, probes] of Object.entries(PROBES)) {
    const rights = [];
    for (const [right, request] of Object.entries(probes(client))) {
      const { error } = await request;
      if (!error || error.code?.startsWith("23")) rights.push(right);
      else if (error.code === "42501" && /permission denied/i.test(error.message)) continue;
      // The right exists, but the row policy stopped this particular row.
      else if (error.code === "42501" && /row-level security/i.test(error.message)) rights.push(`${right} (RLS-limited)`);
      else rights.push(`?${error.code ?? error.message}:${right}`);
    }
    lines.push(`${table}: ${rights.join(", ") || "-"}`);
  }
  return lines;
}

function refuse(reason) {
  console.error(`REFUSED before any write: ${reason}`);
  process.exit(2);
}

/** Bounded polling for work the app does in the background (after()). */
async function waitFor(fn, { timeoutMs = 15_000, intervalMs = 500 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value || Date.now() >= deadline) return value;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

const utcDay = () => new Date().toISOString().slice(0, 10);

/** What a visitor sees: no <script> data (React's copy of the page), no <!-- --> text markers. */
const visible = (html) => html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!-- -->/g, "");
const count = (text, needle) => text.split(needle).length - 1;
/** Every whole word "Free" with a little context (so "Freebie" does not count). */
const freeWords = (text) => [...text.matchAll(/.{0,30}\bFree\b.{0,10}/g)].map((m) => m[0].replace(/\s+/g, " "));
/** The "Prices checked" time a game page shows (when CheapShark reported the prices). */
const observedAtOf = (html) => html.match(/data-observed-at="([^"]+)"/)?.[1] ?? null;
/** Undo React's escaping of attribute values (value="{&quot;id&quot;:…}"). */
const unescapeAttr = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** The page's <title> text. */
const titleOf = (html) => html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
/** The verdict word on a game page, or null when no verdict is shown. */
const verdictOf = (html) => visible(html).match(/our advice is <\/span><span[^>]*>([A-Z ]+)<\/span>/)?.[1] ?? null;

function pageFetcher(appUrl) {
  return async (path, cookie) => {
    const response = await fetch(`${appUrl}${path}`, { redirect: "manual", headers: cookie ? { cookie } : {} });
    return { status: response.status, location: response.headers.get("location") ?? "", body: await response.text(), headers: response.headers };
  };
}

/* ---------------------------------------------- offline app check ---- */

async function runOffline() {
  const catalogue = makeCatalogue(String(randomInt(100000, 1000000)));
  const fixtures = await startFixtureServer(catalogue);
  let app;
  try {
    app = await startApp({ supabase: null, cheapSharkBase: fixtures.baseUrl });
    const getPage = pageFetcher(app.url);
    const { questId, racerId, expected } = catalogue;

    await check("O1", "app runs in test mode: .env.local not loaded, Supabase off", async () => {
      // Next prints "- Environments: <files>" whenever it loads an env file.
      expect(!app.output().includes(".env.local"), "the app output mentions .env.local");
      expect(!app.output().includes("Environments:"), "the app loaded an env file");
      const account = await getPage("/account");
      expect(!account.body.includes("Member since"), "account data shown with Supabase off");
    });
    await check("O2", "home page lists the fixture deals (not real CheapShark data)", async () => {
      const home = await getPage("/");
      expect(home.status === 200, `status ${home.status}`);
      expect(home.body.includes(expected.questTitle) && home.body.includes(expected.racerTitle), "fixture titles missing");
      expect(fixtures.requests.some((r) => r.startsWith("/api/1.0/deals")), "the fixture server got no /deals request");
    });
    await check("O3", "search finds a fixture game; an unknown title shows the empty state", async () => {
      const hit = await getPage(`/search?q=${encodeURIComponent("Fixture Racer")}`);
      expect(hit.body.includes(expected.racerTitle), "Fixture Racer not found");
      const miss = await getPage("/search?q=zzzz");
      expect(miss.body.includes("No games found for"), "empty state missing");
    });
    await check("O4", "game page: cheapest offer first, fixed price $12.34, receipt saves $37.65", async () => {
      const page = await getPage(`/game/${questId}`);
      expect(page.status === 200, `status ${page.status}`);
      expect(page.body.includes("$12.34"), "$12.34 missing");
      const one = page.body.indexOf("Fixture Store One");
      const seven = page.body.indexOf("Fixture Store Seven");
      expect(one !== -1 && seven !== -1 && one < seven, "offers not sorted cheapest first");
      expect(page.body.includes("$37.65"), "receipt saving $37.65 missing ($49.99 − $12.34)");
    });
    await check("O5", "unknown game id shows the not-found page", async () => {
      const page = await getPage(`/game/8${racerId.slice(1, -1)}9`);
      expect(page.body.includes("We couldn"), `no not-found text (status ${page.status})`);
      return `HTTP ${page.status}`;
    });
    // ---- H1: unknown is not zero (edge-case games, see fixtures.mjs) ----
    await check("O7", "Glitch: a null-price offer is ignored; $4.99 wins; same-store ratings 4 and 7 kept; stale 10 ignored → WAIT", async () => {
      const page = visible((await getPage(`/game/${catalogue.glitchId}`)).body);
      expect(!/\bFree\b/.test(page), "'Free' shown although no offer is free");
      expect(page.includes("$4.99"), "$4.99 missing");
      expect(!page.includes("Fixture Store Seven"), "the null-price offer (store 7) is listed");
      expect(page.includes("Common · 4.0") && page.includes("Rare · 7.0"), "the two store-1 editions do not show their own ratings 4.0 and 7.0");
      const verdict = verdictOf((await getPage(`/game/${catalogue.glitchId}`)).body);
      expect(verdict === "WAIT", `verdict ${verdict}, expected WAIT (the stale 10.0 rating must not count)`);
    });
    await check("O8", "Unknown: no valid price → no Free, no verdict, no receipt, no invented low", async () => {
      const raw = (await getPage(`/game/${catalogue.unknownId}`)).body;
      const page = visible(raw);
      expect(page.includes(expected.unknownTitle), "page did not render");
      expect(!/\bFree\b/.test(page), "'Free' shown for unknown prices");
      expect(verdictOf(raw) === null, `a verdict is shown: ${verdictOf(raw)}`);
      expect(!page.includes("You pay"), "a savings receipt is shown");
      expect(!page.includes("$0.00"), "$0.00 shown (missing low became zero?)");
    });
    await check("O9", "Freebie: genuine zero is 'Free' and BUY; out-of-range rating 11 shows no rarity", async () => {
      const raw = (await getPage(`/game/${catalogue.freebieId}`)).body;
      const page = visible(raw);
      expect(/\bFree\b/.test(page), "'Free' missing for a free game");
      expect(verdictOf(raw) === "BUY", `verdict ${verdictOf(raw)}, expected BUY`);
      expect(!page.includes("11.0"), "rating 11 displayed");
    });
    await check("O10", "search: only the genuinely free game says Free (Unknown's blank price does not)", async () => {
      const page = visible((await getPage("/search?q=Fixture")).body);
      expect(page.includes(expected.unknownTitle) && page.includes(expected.freebieTitle), "fixture games missing from results");
      const free = freeWords(page);
      expect(free.length === 1, `'Free' as a word ${free.length} times, expected 1: ${JSON.stringify(free)}`);
      return `${count(page, "Free")} raw matches incl. the title "Freebie"; 1 whole word: ${JSON.stringify(free[0])}`;
    });
    await check("O11", "home: invalid prices never become deals; rating 11 shows no rarity", async () => {
      const page = visible((await getPage("/")).body);
      expect(page.includes(expected.freebieTitle), "Freebie missing from the board");
      expect(!page.includes(expected.unknownTitle), "a game with no valid price is on the deals board");
      const free = freeWords(page);
      expect(free.length === 1, `'Free' as a word ${free.length} times, expected 1: ${JSON.stringify(free)}`);
      return `${count(page, "Free")} raw matches incl. the title "Freebie"; 1 whole word: ${JSON.stringify(free[0])}`;
      expect(!page.includes("11.0"), "rating 11 displayed");
    });

    // ---- M5: provider failures vs. genuinely missing data ----
    await check("O13", "429, 503 and timeout: retry page, not 'Game not found' (title or body)", async () => {
      const results = [];
      for (const [label, gameId] of [["429", catalogue.rateLimitedId], ["503", catalogue.serverErrorId], ["timeout", catalogue.slowId]]) {
        const page = await getPage(`/game/${gameId}`);
        const shown = visible(page.body);
        expect(shown.includes("Prices could not be loaded") && shown.includes("Try again"), `${label}: no retry page (HTTP ${page.status})`);
        expect(!/not found/i.test(titleOf(page.body)), `${label}: title says "${titleOf(page.body)}"`);
        expect(!shown.includes("We couldn"), `${label}: shows the not-found text`);
        results.push(`${label} → HTTP ${page.status}, title "${titleOf(page.body)}"`);
      }
      return results.join("; ");
    });
    await check("O14", "confirmed empty offers say 'no store is selling'; missing history keeps the price", async () => {
      const soldout = visible((await getPage(`/game/${catalogue.soldoutId}`)).body);
      expect(soldout.includes("No store is selling this game right now."), "Soldout: no 'No store is selling' state");
      expect(!soldout.includes("Price unavailable"), "Soldout: says 'Price unavailable' although the list is confirmed empty");
      const nohistory = await getPage(`/game/${catalogue.nohistoryId}`);
      const shown = visible(nohistory.body);
      expect(nohistory.status === 200 && shown.includes("$6.66"), `Nohistory: price $6.66 missing (HTTP ${nohistory.status})`);
      expect(shown.includes("No price history from CheapShark"), "Nohistory: the unknown low is not shown as unknown");
      return "Soldout: no-offers state; Nohistory: $6.66 with unknown low";
    });

    await check("O6", "every request the app made was answered by an implemented fixture", async () => {
      expect(fixtures.requests.length > 0, "no requests");
      expect(fixtures.unhandled.length === 0, `unanswered: ${fixtures.unhandled.join(", ")}`);
      const endpoints = [...new Set(fixtures.requests.map((r) => r.split("?")[0]))].sort();
      return `${fixtures.requests.length} requests to ${endpoints.join(", ")}`;
    });
  } catch (error) {
    record("SETUP", "offline app check", false, error instanceof Error ? error.message : String(error));
  } finally {
    app?.stop();
  }

  // H2: a failed snapshot insert must leave the game page usable. Start a second
  // app whose database address is a closed local port, so every write fails.
  // M5: in this app the store list fails too (a fresh app has no cached copy).
  let broken;
  fixtures.faults.stores = true;
  try {
    const closed = "http://127.0.0.1:9"; // port 9 ("discard"): nothing listens on Windows/Linux by default
    broken = await startApp({
      supabase: { url: closed, publishableKey: "sb_publishable_unreachable", secretKey: "sb_secret_unreachable" },
      cheapSharkBase: fixtures.baseUrl,
    });
    const getBroken = pageFetcher(broken.url);
    await check("O12", "database unreachable: the game page still works; the failed snapshot is only logged", async () => {
      const page = await getBroken(`/game/${catalogue.questId}`);
      expect(page.status === 200 && visible(page.body).includes("$12.34"), `status ${page.status}`);
      const logged = await waitFor(async () => broken.output().includes("Could not record price snapshot"), { timeoutMs: 20_000 });
      expect(logged, "no 'Could not record price snapshot' log line (was the insert attempted?)");
      return "page 200 with prices; insert failure logged";
    });
    await check("O15", "store list down: game page keeps every offer with a fallback store name; home board keeps its deals", async () => {
      const page = await getBroken(`/game/${catalogue.questId}`);
      const shown = visible(page.body);
      expect(page.status === 200 && shown.includes("$12.34") && shown.includes("$15.00"), `offers missing (HTTP ${page.status})`);
      expect(shown.includes("Store #1") && shown.includes("Store #7"), "no fallback store names");
      const home = visible((await getBroken("/")).body);
      expect(home.includes(catalogue.expected.questTitle) && !home.includes("Could not load deals"), "home board lost its deals");
      expect(fixtures.requests.some((r) => r.startsWith("/api/1.0/stores")), "the app never asked for the store list");
      return "offers shown as Store #1 / Store #7; board intact";
    });
  } catch (error) {
    record("SETUP", "app with unreachable database", false, error instanceof Error ? error.message : String(error));
  } finally {
    broken?.stop();
    await fixtures.close();
  }
}

/* -------------------------------------------- full integration run --- */

async function preflight(target) {
  const admin = createClient(target.url, target.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const anon = createClient(target.url, target.publishableKey, { auth: { persistSession: false } });

  const users = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (users.error) refuse(`the secret key was not accepted by IT_SUPABASE_URL (${users.error.status || users.error.message}).`);
  const others = users.data.users.filter((u) => !TEST_EMAIL.test(u.email ?? ""));
  if (others.length > 0) {
    refuse(`the target project has ${others.length} account(s) not created by this test. A disposable project has none; delete them or use another project.`);
  }

  const publicRead = await anon.from("price_snapshots").select("id", { count: "exact", head: true });
  if (publicRead.error) refuse(`the publishable key or the migrations do not work on IT_SUPABASE_URL (${publicRead.error.code ?? publicRead.error.message}).`);
  // The secret key needs a few rights for checking and cleanup (supabase/tests/disposable_setup.sql).
  // The delete matches no row (ids never start with 0); it only tests the permission.
  const needs = [
    ["select on profiles", admin.from("profiles").select("id").limit(1)],
    ["select on wishlist_items", admin.from("wishlist_items").select("id").limit(1)],
    ["delete on price_snapshots", admin.from("price_snapshots").delete().eq("game_id", "0")],
  ];
  const missing = [];
  for (const [right, request] of needs) {
    const { error } = await request;
    if (error) missing.push(`${right} (${error.code ?? error.message})`);
  }
  if (missing.length > 0) {
    refuse(`the secret key lacks: ${missing.join(", ")}. Apply supabase/migrations, then supabase/tests/disposable_setup.sql, in the test project.`);
  }

  return { admin, staleTestUsers: users.data.users.length };
}

async function runIntegration() {
  // 1. Decide (no network). Only the two public values of .env.local are read.
  const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};
  if (process.env.APP_URL) env.APP_URL ??= process.env.APP_URL;
  const live = existsSync(".env.local") ? readLiveProject(readFileSync(".env.local", "utf8")) : {};
  const decision = resolveTarget(env, live);
  if (!decision.ok) refuse(decision.reason);
  const { target } = decision;

  // 2. Read-only preflight.
  const { admin, staleTestUsers } = await preflight(target);
  console.log(`Target: disposable project "${target.ref}" (preflight passed${staleTestUsers ? `, ${staleTestUsers} leftover test user(s) from an earlier run` : ""}).`);

  // 3. Fixtures and app.
  const runId = String(randomInt(100000, 1000000));
  const catalogue = makeCatalogue(runId);
  const { questId, racerId, glitchId, unknownId, freebieId, expected } = catalogue;
  const plantedId = `8${runId}9`; // used only in refused inserts
  const deniedSnapshotId = `8${runId}3`;
  const dayTestId = `8${runId}7`; // only used by H5 (direct writes with fixed dates)
  const coverTestId = `8${runId}84`; // only used by L2b (a refused insert)
  const ledger = { userIds: [], gameIds: [questId, racerId, glitchId, unknownId, freebieId, plantedId, deniedSnapshotId, dayTestId, coverTestId] };
  const fixtures = await startFixtureServer(catalogue);
  let app;

  async function createTestUser(label, confirmed = true) {
    const email = `gamedeal-it-${Date.now()}-${label}@example.com`;
    const password = randomBytes(18).toString("base64url");
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: confirmed,
      user_metadata: { display_name: `Integration ${label.toUpperCase()}` },
    });
    if (error) throw new Error(`createUser ${label}: ${error.message}`);
    ledger.userIds.push(data.user.id);
    return { id: data.user.id, email, password };
  }

  /** A user-level client that keeps its session cookies in a Map, like a browser. */
  function browserLikeClient() {
    const jar = new Map();
    const client = createServerClient(target.url, target.publishableKey, {
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: (cookies) => {
          for (const { name, value, options } of cookies) {
            if (!value || options?.maxAge === 0) jar.delete(name);
            else jar.set(name, value);
          }
        },
      },
    });
    return { client, jar, cookieHeader: () => [...jar].map(([name, value]) => `${name}=${value}`).join("; ") };
  }

  const snapshotRows = async (gameId) => {
    const { data, error } = await admin.from("price_snapshots").select("best_price, store_id, captured_on, captured_at").eq("game_id", gameId);
    if (error) throw new Error(error.message);
    return data;
  };

  try {
    app = await startApp({ supabase: target, cheapSharkBase: fixtures.baseUrl });
    const getPage = pageFetcher(app.url);

    await check("F0", "test app uses the fixtures and did not load .env.local", async () => {
      expect(!app.output().includes(".env.local"), "the app output mentions .env.local");
      const home = await getPage("/");
      expect(home.body.includes(expected.questTitle), "fixture game missing on the home page");
    });

    const a = await createTestUser("a");
    const b = await createTestUser("b");
    const anon = createClient(target.url, target.publishableKey, { auth: { persistSession: false } });
    const sa = browserLikeClient();
    const sb = browserLikeClient();

    // ---------------------------------------------------------- auth ---
    await check("A1", "confirmed user can log in with email + password", async () => {
      const { error } = await sa.client.auth.signInWithPassword({ email: a.email, password: a.password });
      expect(!error, error?.message);
      expect([...sa.jar.keys()].some((k) => k.startsWith(`sb-${target.ref === "local" ? "127" : target.ref}-auth-token`)), "no session cookie for the disposable project");
    });
    await sb.client.auth.signInWithPassword({ email: b.email, password: b.password });

    await check("A2", "wrong password is rejected", async () => {
      const { error } = await anon.auth.signInWithPassword({ email: a.email, password: "wrong-password-123" });
      expect(error?.code === "invalid_credentials", `expected invalid_credentials, got ${error?.code ?? "success"}`);
    });

    await check("A3", "unconfirmed user cannot log in (Confirm email is ON)", async () => {
      const u = await createTestUser("unconfirmed", false);
      const { error } = await anon.auth.signInWithPassword({ email: u.email, password: u.password });
      expect(error?.code === "email_not_confirmed", `expected email_not_confirmed, got ${error?.code ?? "success"}`);
    });

    // ------------------------------------------------------ database ---
    await check("D3", "sign-up trigger created A's profile with display name", async () => {
      const { data, error } = await sa.client.from("profiles").select("id, display_name");
      expect(!error, error?.message);
      expect(data.length === 1 && data[0].id === a.id, `A sees ${data.length} profiles`);
      expect(data[0].display_name === "Integration A", `display_name = ${data[0].display_name}`);
    });

    await check("W1", "A adds five fixture games with fixed targets; id, user_id and created_at are filled by the database", async () => {
      const sentAt = Date.now();
      const { data, error } = await sa.client
        .from("wishlist_items")
        .insert([
          { game_id: questId, title: expected.questTitle, target_price: 15 }, // best 12.34 → reached
          { game_id: racerId, title: expected.racerTitle, target_price: 4 }, // best 4.50 → not reached
          { game_id: glitchId, title: expected.glitchTitle, target_price: 1 }, // null offer ignored, best 4.99 → not reached (H1)
          { game_id: unknownId, title: expected.unknownTitle, target_price: 100 }, // no valid price → never reached (H1)
          { game_id: freebieId, title: expected.freebieTitle, target_price: 0 }, // genuinely free → zero target reached (H1)
        ])
        .select("id, user_id, created_at");
      expect(!error, error?.message);
      expect(data.length === 5 && data.every((row) => row.user_id === a.id), "user_id is not A");
      expect(data.every((row) => /^[0-9a-f-]{36}$/.test(row.id)), "a row has no database id");
      // Database time vs this machine's clock: allow 5 minutes of clock difference.
      const offsets = data.map((row) => Math.abs(Date.parse(row.created_at) - sentAt));
      expect(offsets.every((ms) => ms < 5 * 60_000), `created_at is ${Math.max(...offsets)} ms away from now`);
    });

    await check("W2", "adding the same game twice is refused (unique)", async () => {
      const { error } = await sa.client.from("wishlist_items").insert({ game_id: questId, title: expected.questTitle });
      expect(error?.code === "23505", `expected 23505, got ${error?.code ?? "success"}`);
    });

    await check("I1", "B cannot see A's wishlist or profile", async () => {
      const items = await sb.client.from("wishlist_items").select("id");
      const profiles = await sb.client.from("profiles").select("id");
      expect(items.data.length === 0, `B sees ${items.data.length} wishlist rows`);
      expect(profiles.data.length === 1 && profiles.data[0].id === b.id, "B sees a profile that is not theirs");
    });

    await check("I2", "B cannot update or delete A's items", async () => {
      const upd = await sb.client.from("wishlist_items").update({ target_price: 0 }).eq("user_id", a.id).select("id");
      const del = await sb.client.from("wishlist_items").delete().eq("user_id", a.id).select("id");
      expect(upd.data.length === 0 && del.data.length === 0, "B changed A's rows");
      const still = await sa.client.from("wishlist_items").select("target_price").eq("game_id", questId).single();
      expect(Number(still.data.target_price) === 15, "A's row was modified");
    });

    await check("I3", "B cannot insert a row owned by A (attempted, refused)", async () => {
      const { error } = await sb.client.from("wishlist_items").insert({ user_id: a.id, game_id: plantedId, title: "Planted" });
      expect(error?.code === "42501", `expected 42501, got ${error?.code ?? "success"}`);
    });

    await check("D4", "only target_price can be changed; negative price refused", async () => {
      const title = await sa.client.from("wishlist_items").update({ title: "Hacked" }).eq("game_id", questId);
      expect(title.error?.code === "42501", `title update: ${title.error?.code ?? "allowed"}`);
      const negative = await sa.client.from("wishlist_items").update({ target_price: -1 }).eq("game_id", questId);
      expect(negative.error?.code === "23514", `negative price: ${negative.error?.code ?? "allowed"}`);
    });

    await check("D5", "anonymous visitors cannot read wishlists or profiles", async () => {
      const w = await anon.from("wishlist_items").select("id");
      const p = await anon.from("profiles").select("id");
      expect(w.error?.code === "42501" && p.error?.code === "42501", `wishlist ${w.error?.code}, profiles ${p.error?.code}`);
    });

    await check("D6", "nobody but the server can write price history (inserts attempted, refused)", async () => {
      const row = { game_id: deniedSnapshotId, best_price: 0.01, store_id: "1" };
      const asAnon = await anon.from("price_snapshots").insert(row);
      const asUser = await sb.client.from("price_snapshots").insert(row);
      const read = await anon.from("price_snapshots").select("id").limit(1);
      expect(asAnon.error?.code === "42501", `anon insert: ${asAnon.error?.code ?? "allowed"}`);
      expect(asUser.error?.code === "42501", `user insert: ${asUser.error?.code ?? "allowed"}`);
      expect(!read.error, `anon read: ${read.error?.message}`);
      expect((await snapshotRows(deniedSnapshotId)).length === 0, "a refused insert left a row");
    });

    await check("D7", "wishlist limit: 50 games max", async () => {
      const rows = Array.from({ length: 49 }, (_, i) => ({ game_id: String(5000 + i), title: `Filler ${i}` }));
      const fill = await sb.client.from("wishlist_items").insert(rows);
      expect(!fill.error, `filling: ${fill.error?.message}`);
      const fiftieth = await sb.client.from("wishlist_items").insert({ game_id: "6000", title: "Fiftieth" });
      const fiftyFirst = await sb.client.from("wishlist_items").insert({ game_id: "6001", title: "One too many" });
      expect(!fiftieth.error, `50th item refused: ${fiftieth.error?.message}`);
      expect(fiftyFirst.error?.message.includes("wishlist_limit"), `51st: ${fiftyFirst.error?.message ?? "allowed"}`);
      await sb.client.from("wishlist_items").delete().eq("user_id", b.id);
    });

    // ------------------------------------- effective rights (audit L2) ---
    // What each API role can really do in this project, asked of the database
    // itself (see PROBES). "(test only)" rights come from
    // supabase/tests/disposable_setup.sql and do not exist in the live schema.
    await check("L2a", "effective rights: anonymous, logged-in and server roles can do only what the app needs", async () => {
      const want = {
        anon: ["profiles: -", "wishlist_items: -", "price_snapshots: select"],
        authenticated: [
          "profiles: select, update(display_name)",
          "wishlist_items: select, insert, update(target_price), delete",
          "price_snapshots: select",
        ],
        service_role: [
          "profiles: select", // (test only)
          "wishlist_items: select", // (test only)
          "price_snapshots: select, insert, delete", // delete: (test only)
        ],
      };
      const got = {
        anon: await capabilities(anon),
        authenticated: await capabilities(sb.client),
        service_role: await capabilities(admin),
      };
      for (const [role, lines] of Object.entries(got)) console.log(`        ${role.padEnd(13)} ${lines.join(" | ")}`);
      for (const role of Object.keys(want)) {
        const wrong = got[role].filter((line, i) => line !== want[role][i]);
        expect(wrong.length === 0, `${role}: ${wrong.join(" | ")}`);
      }
      expect((await snapshotRows("x")).length === 0, "a probe left a row");
    });

    await check("L2b", "a cover URL over 500 characters is refused (client data is untrusted)", async () => {
      const long = await sb.client
        .from("wishlist_items")
        .insert({ game_id: coverTestId, title: "Long cover", thumb: `https://example.com/${"a".repeat(600)}` });
      // If it was wrongly accepted, remove it at once so later checks (I5) see B's empty list.
      const removed = await sb.client.from("wishlist_items").delete().eq("game_id", coverTestId).select("id");
      expect(long.error?.code === "23514", `600-character cover: ${long.error?.code ?? "accepted"}`);
      expect(removed.data.length === 0, `${removed.data.length} row(s) had been saved`);
    });

    // ------------------------------------------------- app (HTTP) ---
    await check("P1", "logged out: /account and /wishlist redirect to /login", async () => {
      const acc = await getPage("/account");
      const wl = await getPage("/wishlist");
      expect(acc.status === 307 && acc.location.includes("/login?next=%2Faccount"), `/account → ${acc.status} ${acc.location}`);
      expect(wl.status === 307 && wl.location.includes("/login?next=%2Fwishlist"), `/wishlist → ${wl.status} ${wl.location}`);
    });

    await check("S1", "A's session cookie opens /account and shows A's email + display name", async () => {
      const page = await getPage("/account", sa.cookieHeader());
      expect(page.status === 200, `status ${page.status} ${page.location}`);
      expect(page.body.includes(a.email), "A's email not on the page");
      expect(page.body.includes("Integration A"), "display name not on the page");
    });

    let observedShown = null; // set by H1, compared by H4
    // Snapshot test BEFORE any other visit to the game page: known initial state.
    await check("H1", "first view of a game page stores exactly one observation: fixed price, store, UTC day", async () => {
      expect((await snapshotRows(questId)).length === 0, "precondition: a snapshot for this run's game already exists");
      const dayBefore = utcDay();
      const page = await getPage(`/game/${questId}`);
      expect(page.status === 200 && page.body.includes("$12.34"), `game page: status ${page.status}`);
      observedShown = observedAtOf(page.body);
      expect(observedShown, "the page shows no 'Prices checked' time");
      const rows = await waitFor(async () => {
        const found = await snapshotRows(questId);
        return found.length > 0 ? found : null;
      });
      const dayAfter = utcDay();
      expect(dayBefore === dayAfter, "the run crossed midnight UTC; run it again");
      expect(rows, "no snapshot row within 15 s");
      expect(rows.length === 1, `${rows.length} rows`);
      expect(Number(rows[0].best_price) === expected.questBestPrice, `best_price ${rows[0].best_price}, expected ${expected.questBestPrice}`);
      expect(rows[0].store_id === expected.questBestStore, `store_id ${rows[0].store_id}, expected ${expected.questBestStore}`);
      expect(rows[0].captured_on === dayBefore, `captured_on ${rows[0].captured_on}, expected ${dayBefore}`);
      // H2: dated by the observation shown on the page, not by the later write.
      expect(new Date(rows[0].captured_at).getTime() === new Date(observedShown).getTime(), `captured_at ${rows[0].captured_at} ≠ observed ${observedShown}`);
      return `best_price ${rows[0].best_price}, store ${rows[0].store_id}, day ${rows[0].captured_on}, captured_at = observed time`;
    });
    const firstSnapshot = (await snapshotRows(questId))[0];

    await check("I4", "/wishlist for A: 'Target reached' only for Quest (12.34 ≤ 15) and Freebie (0 ≤ 0); not Racer, Glitch, Unknown", async () => {
      const page = await getPage("/wishlist", sa.cookieHeader());
      expect(page.status === 200, `status ${page.status}`);
      const shown = visible(page.body);
      for (const title of [expected.questTitle, expected.racerTitle, expected.glitchTitle, expected.unknownTitle, expected.freebieTitle]) {
        expect(shown.includes(title), `${title} missing`);
      }
      // Each item is one <li>; check the badge per game, not just a total.
      const items = shown.split("<li").slice(1);
      const itemOf = (title) => items.find((html) => html.includes(title)) ?? "";
      const reached = (title) => itemOf(title).includes("Target reached");
      expect(reached(expected.questTitle) && reached(expected.freebieTitle), "badge missing on Quest or Freebie");
      expect(!reached(expected.racerTitle) && !reached(expected.glitchTitle) && !reached(expected.unknownTitle), "badge on a game that did not reach its target");
      expect(itemOf(expected.unknownTitle).includes("Price unavailable"), "Unknown does not say 'Price unavailable'");
      expect(!/\bFree\b/.test(itemOf(expected.unknownTitle)), "Unknown shows 'Free'");
      expect(itemOf(expected.glitchTitle).includes("$4.99"), "Glitch does not show $4.99");
      expect(shown.includes("2 reached your target price"), "summary '2 reached your target price' missing");
      return "badges on Quest and Freebie only";
    });

    await check("I5", "/wishlist for B does not contain A's games", async () => {
      const page = await getPage("/wishlist", sb.cookieHeader());
      expect(page.status === 200, `status ${page.status}`);
      expect(!page.body.includes(expected.questTitle), "B sees A's game");
      expect(page.body.includes("Your wishlist is empty"), "empty state missing");
    });

    // ------------------------------------- M5: partial failures -------
    const c = await createTestUser("c");
    const sc = browserLikeClient();
    await sc.client.auth.signInWithPassword({ email: c.email, password: c.password });
    const rowsOfC = async () => (await sc.client.from("wishlist_items").select("game_id")).data ?? [];

    /**
     * Press "Add to wishlist" on Quest's page like a browser WITHOUT JavaScript:
     * post the form's own hidden fields back, with gameId replaced. The answer
     * is the page re-rendered with the action's result message.
     * session: whose cookies to send; pageId: a game NOT on that user's list,
     * so its page shows the add form.
     */
    async function submitAdd(gameId, session = sc, pageId = questId) {
      const page = await getPage(`/game/${pageId}`, session.cookieHeader());
      const form = (page.body.match(/<form[^>]*>[\s\S]*?<\/form>/g) ?? []).find((html) => html.includes('name="gameId"'));
      if (!form) throw new Error("no add form on the game page");
      const body = new FormData();
      for (const input of form.match(/<input[^>]*>/g) ?? []) {
        const name = input.match(/name="([^"]*)"/)?.[1];
        if (!name) continue;
        body.append(name, name === "gameId" ? gameId : unescapeAttr(input.match(/value="([^"]*)"/)?.[1] ?? ""));
      }
      const response = await fetch(`${app.url}/game/${pageId}`, {
        method: "POST",
        body,
        redirect: "manual",
        headers: { cookie: session.cookieHeader(), origin: app.url },
      });
      return { status: response.status, shown: visible(await response.text()) };
    }

    await check("M1", "add form without JavaScript works (control): a real game is added", async () => {
      const result = await submitAdd(racerId);
      const rows = await rowsOfC();
      expect(rows.some((row) => row.game_id === racerId), `Racer was not added (HTTP ${result.status})`);
      await sc.client.from("wishlist_items").delete().eq("game_id", racerId);
      expect((await rowsOfC()).length === 0, "could not reset C's wishlist");
      return `HTTP ${result.status}, row added, then removed again`;
    });

    await check("M2", "add while CheapShark answers 429: 'try again' message, not 'could not be found'; nothing saved", async () => {
      const result = await submitAdd(catalogue.rateLimitedId);
      expect(result.shown.includes("The price service is not responding"), `no retry message (HTTP ${result.status})`);
      expect(!result.shown.includes("could not be found"), "says the game could not be found");
      expect((await rowsOfC()).length === 0, "a row was saved");
      return `HTTP ${result.status}, retry message shown`;
    });

    await check("M3", "add for a game CheapShark does not know: 'could not be found'; nothing saved", async () => {
      const result = await submitAdd(`8${runId}99`);
      expect(result.shown.includes("This game could not be found."), `no not-found message (HTTP ${result.status})`);
      expect((await rowsOfC()).length === 0, "a row was saved");
      return `HTTP ${result.status}`;
    });

    await check("M4", "50-game wishlist: one failed batch of 25 and one malformed record cost only their own prices", async () => {
      const { error } = await sc.client
        .from("wishlist_items")
        .insert(catalogue.bulkIds.map((id) => ({ game_id: id, title: catalogue.bulkGame(id).info.title })));
      expect(!error, error?.message);
      const page = await getPage("/wishlist", sc.cookieHeader());
      expect(page.status === 200, `status ${page.status}`);
      const shown = visible(page.body);
      // Wishlist cards only (<li …>, not <link>; header links are <li> too).
      const items = shown.split(/<li[\s>]/).slice(1).filter((html) => /Bulk \d\d /.test(html));
      expect(items.length === 50, `${items.length} of 50 games listed`);
      const itemOf = (id) => items.find((html) => html.includes(catalogue.bulkGame(id).info.title)) ?? "";
      let priced = 0;
      catalogue.bulkIds.forEach((id, i) => {
        const item = itemOf(id);
        const nn = id.slice(-2);
        if (i >= 25) expect(item.includes("Price unavailable") && !item.includes("Not on sale"), `${nn} (failed batch) does not say 'Price unavailable'`);
        else if (id === catalogue.bulkSoldoutId) expect(item.includes("Not on sale anywhere right now"), `${nn} (confirmed empty) does not say 'Not on sale'`);
        else if (id === catalogue.bulkMalformedId) expect(item.includes("Price unavailable"), `${nn} (malformed) does not say 'Price unavailable'`);
        else {
          expect(item.includes(`Now $2.${nn} at Fixture Store One`), `${nn} lost its price`);
          priced++;
        }
      });
      expect(shown.includes("50 of 50 games"), "count line missing");
      expect(shown.includes("25 of 50 current prices could not be loaded."), "partial-failure notice missing");
      return `50 listed; ${priced} priced, 1 confirmed sold out, 1 malformed + 25 in the failed batch say 'Price unavailable'`;
    });

    await check("W3", "game page shows the wishlist state for the logged-in user", async () => {
      const forA = await getPage(`/game/${questId}`, sa.cookieHeader());
      const forB = await getPage(`/game/${questId}`, sb.cookieHeader());
      const loggedOut = await getPage(`/game/${questId}`);
      expect(forA.body.includes("On your wishlist"), "A: 'On your wishlist' missing");
      expect(forB.body.includes("Add to wishlist"), "B: 'Add to wishlist' missing");
      expect(loggedOut.body.includes("to add this game to your wishlist"), "logged out: log-in hint missing");
    });

    await check("H2", "more views the same day keep exactly one, unchanged row", async () => {
      await new Promise((resolve) => setTimeout(resolve, 3000)); // give after() time to (not) write
      const rows = await snapshotRows(questId);
      expect(rows.length === 1, `${rows.length} rows`);
      expect(rows[0].captured_at === firstSnapshot?.captured_at, "the first observation was replaced");
    });

    await check("H4", "a cache hit keeps the original observation time (page and stored row agree)", async () => {
      const again = observedAtOf((await getPage(`/game/${questId}`)).body);
      expect(again === observedShown, `second view shows ${again}, first showed ${observedShown}`);
      const rows = await snapshotRows(questId);
      expect(rows.length === 1 && new Date(rows[0].captured_at).getTime() === new Date(again).getTime(), "stored time changed");
      return `both views: ${again}`;
    });

    await check("H5", "database days follow the observation time; racing writes leave one unchanged winner", async () => {
      // Fixed past timestamps (controlled time), written exactly as the app writes them.
      const write = (captured_at, best_price) =>
        admin.from("price_snapshots").upsert(
          { game_id: dayTestId, best_price, store_id: "1", captured_at },
          { onConflict: "game_id,captured_on", ignoreDuplicates: true },
        );
      const byDay = async () => Object.fromEntries((await snapshotRows(dayTestId)).map((r) => [r.captured_on, r]));

      expect((await write("2026-01-10T23:59:00.000Z", 5)).error === null, "first write failed");
      // The same 23:59 observation written again later (a delayed or repeated write).
      expect((await write("2026-01-10T23:59:00.000Z", 5)).error === null, "repeat write failed");
      let days = await byDay();
      expect(Object.keys(days).join() === "2026-01-10", `days after the 23:59 observation: ${Object.keys(days)}`);

      expect((await write("2026-01-11T00:02:00.000Z", 4)).error === null, "00:02 write failed");
      days = await byDay();
      expect(days["2026-01-11"] && Number(days["2026-01-11"].best_price) === 4, "the fresh 00:02 observation did not get its own day");

      // Two writes for the same game and day at the same moment.
      const [a1, a2] = await Promise.all([write("2026-01-12T08:00:00.000Z", 3), write("2026-01-12T08:01:00.000Z", 2)]);
      expect(!a1.error && !a2.error, "a racing write errored");
      const winner = (await byDay())["2026-01-12"];
      const pair = `${Number(winner.best_price)}@${new Date(winner.captured_at).toISOString()}`;
      expect(pair === "3@2026-01-12T08:00:00.000Z" || pair === "2@2026-01-12T08:01:00.000Z", `winner is a mix of both writes: ${pair}`);
      // A later write for that day changes nothing.
      await write("2026-01-12T20:00:00.000Z", 1);
      const after = (await byDay())["2026-01-12"];
      expect(after.captured_at === winner.captured_at && after.best_price === winner.best_price, "the winning row was changed");
      expect((await snapshotRows(dayTestId)).length === 3, "expected exactly 3 rows (Jan 10, 11, 12)");
      return `Jan 10 ← 23:59; Jan 11 ← 00:02; Jan 12 winner ${pair}, unchanged by a later write`;
    });

    await check("H3", "H1 edge cases: Glitch records $4.99 at store 1; Unknown records nothing; Freebie records a real $0", async () => {
      const dayBefore = utcDay();
      for (const id of [glitchId, unknownId, freebieId]) {
        expect((await snapshotRows(id)).length === 0, `precondition: game ${id} already has a snapshot`);
        const page = await getPage(`/game/${id}`);
        expect(page.status === 200, `game ${id}: status ${page.status}`);
      }
      const glitch = await waitFor(async () => ((await snapshotRows(glitchId)).length ? snapshotRows(glitchId) : null));
      const freebie = await waitFor(async () => ((await snapshotRows(freebieId)).length ? snapshotRows(freebieId) : null));
      expect(utcDay() === dayBefore, "the run crossed midnight UTC; run it again");
      // The Unknown write would have happened by now: both others were written after it was requested.
      const unknown = await snapshotRows(unknownId);
      expect(glitch?.length === 1 && Number(glitch[0].best_price) === expected.glitchBestPrice && glitch[0].store_id === "1", `Glitch: ${JSON.stringify(glitch)}`);
      expect(freebie?.length === 1 && Number(freebie[0].best_price) === 0, `Freebie: ${JSON.stringify(freebie)}`);
      expect(unknown.length === 0, `Unknown: ${unknown.length} row(s); an unknown price was stored`);
      return "Glitch 4.99 @ store 1, Freebie 0.00, Unknown none";
    });

    // ------------------------------- M7: limit under parallel requests ---
    // Runs after H3: it opens Glitch's page, and H3 needs Glitch's FIRST view.
    // User D gets 49 games, then pairs of requests are sent at the same time.
    // Each Data API request is its own database transaction (READ COMMITTED,
    // PostgREST's default), so this is what two browser tabs would do.
    const d = await createTestUser("d");
    const sd = browserLikeClient();
    await sd.client.auth.signInWithPassword({ email: d.email, password: d.password });
    const countOfD = async () => (await sd.client.from("wishlist_items").select("id", { count: "exact", head: true })).count;
    const addAsD = (gameId) => sd.client.from("wishlist_items").insert({ game_id: gameId, title: `M7 ${gameId}` });
    const isLimit = (error) => error?.message.includes("wishlist_limit");

    await check("M7a", "49 games + two different games at the same time: one added, one 'full', exactly 50 (10 rounds)", async () => {
      const fill = await sd.client.from("wishlist_items").insert(Array.from({ length: 49 }, (_, i) => ({ game_id: String(5000 + i), title: `M7 filler ${i}` })));
      expect(!fill.error, `filling: ${fill.error?.message}`);
      for (let round = 0; round < 10; round++) {
        const [x, y] = [String(7000 + 2 * round), String(7001 + 2 * round)];
        const results = await Promise.all([addAsD(x), addAsD(y)]);
        const added = results.filter((r) => !r.error).length;
        const full = results.filter((r) => isLimit(r.error)).length;
        expect(added === 1 && full === 1, `round ${round + 1}: ${added} added, ${full} 'full', other: ${results.map((r) => r.error?.code).join("/")}`);
        expect((await countOfD()) === 50, `round ${round + 1}: ${await countOfD()} rows`);
        await sd.client.from("wishlist_items").delete().in("game_id", [x, y]); // back to 49
      }
      return "10 of 10 rounds: one added, one 'full', 50 rows";
    });

    await check("M7b", "a parallel request that fails and rolls back does not block the other one (5 rounds)", async () => {
      for (let round = 0; round < 5; round++) {
        const [x, y] = [String(7100 + 2 * round), String(7101 + 2 * round)];
        // First request: a valid game plus an invalid row, so the whole statement rolls back.
        const doomed = sd.client.from("wishlist_items").insert([{ game_id: x, title: "M7 doomed" }, { game_id: "x", title: "invalid" }]);
        const [first, second] = await Promise.all([doomed, addAsD(y)]);
        expect(first.error, `round ${round + 1}: the invalid batch was accepted`);
        expect(!second.error, `round ${round + 1}: the other request failed: ${second.error?.message}`);
        const rows = (await sd.client.from("wishlist_items").select("game_id").in("game_id", [x, y])).data.map((r) => r.game_id);
        expect(rows.length === 1 && rows[0] === y, `round ${round + 1}: rows ${rows.join(",") || "none"}`);
        expect((await countOfD()) === 50, `round ${round + 1}: ${await countOfD()} rows`);
        await sd.client.from("wishlist_items").delete().eq("game_id", y); // back to 49
      }
      return "5 of 5 rounds: rolled-back request left nothing, the other was added";
    });

    await check("M7c", "the same game twice at the same time: one row (at 49, so the 50th)", async () => {
      const results = await Promise.all([addAsD(questId), addAsD(questId)]);
      const codes = results.map((r) => r.error?.code ?? "ok").sort().join("/");
      expect(codes === "23505/ok", `answers ${codes}`);
      const rows = (await sd.client.from("wishlist_items").select("id").eq("game_id", questId)).data;
      expect(rows.length === 1 && (await countOfD()) === 50, `${rows.length} Quest rows, ${await countOfD()} in total`);
    });

    await check("M7d", "full list, real add form: an existing game is 'Already on your wishlist' (target kept); a new one is 'full'", async () => {
      await sd.client.from("wishlist_items").update({ target_price: 7.5 }).eq("game_id", questId);
      const retry = await submitAdd(questId, sd, glitchId);
      expect(retry.shown.includes("Already on your wishlist."), `retry: no 'already' message (HTTP ${retry.status})`);
      expect(!retry.shown.includes("is full"), "retry: says the list is full");
      const target = (await sd.client.from("wishlist_items").select("target_price").eq("game_id", questId).single()).data;
      expect(Number(target?.target_price) === 7.5, `target changed to ${target?.target_price}`);
      const fiftyFirst = await submitAdd(racerId, sd, glitchId);
      expect(fiftyFirst.shown.includes("Your wishlist is full (50 games)"), `51st: no 'full' message (HTTP ${fiftyFirst.status})`);
      expect((await countOfD()) === 50, `${await countOfD()} rows`);
    });

    await check("M7e", "another user's list is refused the same way, short (A: 5) or full (D: 50)", async () => {
      const short = await sb.client.from("wishlist_items").insert({ user_id: a.id, game_id: plantedId, title: "Planted" });
      const full = await sb.client.from("wishlist_items").insert({ user_id: d.id, game_id: plantedId, title: "Planted" });
      expect(short.error?.code === "42501" && full.error?.code === "42501", `short: ${short.error?.code ?? "accepted"}, full: ${full.error?.code ?? "accepted"}`);
      expect(short.error.message === full.error.message, "the two refusals differ, so they reveal whether a list is full");
      expect(!isLimit(full.error), "the refusal reveals that D's list is full");
      expect((await countOfD()) === 50, "D's list changed");
      return short.error.message;
    });

    await check("S3", "expired access token is refreshed by proxy.ts (new cookie issued, page still works)", async () => {
      const name = [...sa.jar.keys()].find((k) => k.includes("auth-token"))?.replace(/\.\d+$/, "");
      const chunks = [...sa.jar.entries()].filter(([k]) => k === name || k.startsWith(`${name}.`)).sort(([x], [y]) => x.localeCompare(y, undefined, { numeric: true }));
      const raw = chunks.map(([, v]) => v).join("");
      const session = JSON.parse(Buffer.from(raw.replace(/^base64-/, ""), "base64url").toString("utf8"));
      session.expires_at = Math.floor(Date.now() / 1000) - 60; // SIMULATED expiry: the token itself is still valid
      const forged = `${name}=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
      const page = await getPage("/account", forged);
      expect(page.status === 200, `status ${page.status} ${page.location}`);
      expect(page.headers.getSetCookie().join("\n").includes("auth-token"), "no refreshed session cookie in the response");
      expect(page.body.includes(a.email), "page did not show the user after refresh");
      // Session cookie flags (lib/supabase/config.ts): page scripts cannot read
      // it, and cross-site form posts do not carry it. (Secure only on https.)
      const written = page.headers.getSetCookie().filter((line) => line.includes("auth-token") && !/max-age=0/i.test(line));
      expect(written.length > 0 && written.every((line) => /;\s*httponly/i.test(line) && /;\s*samesite=lax/i.test(line)),
        `session cookie flags: ${written.map((line) => line.split(";").slice(1).join(";").trim()).join(" | ")}`);
      for (const line of page.headers.getSetCookie()) {
        const [pair] = line.split(";");
        const [k, ...v] = pair.split("=");
        if (v.join("=")) sa.jar.set(k, v.join("="));
        else sa.jar.delete(k);
      }
    });

    await check("L1", "logout removes the session; the old cookie shows no account data", async () => {
      const oldCookie = sa.cookieHeader();
      const { error } = await sa.client.auth.signOut({ scope: "local" });
      expect(!error, error?.message);
      expect(![...sa.jar.keys()].some((k) => k.includes("auth-token")), "session cookie still present after logout");
      const fresh = await getPage("/account", sa.cookieHeader());
      expect(fresh.status === 307, `after logout /account → ${fresh.status}`);
      const replay = await getPage("/account", oldCookie);
      expect(!replay.body.includes("Member since") && !replay.body.includes("Integration A"), "a copied pre-logout cookie still shows account data");
      expect(replay.status === 307 || replay.body.includes("/login?next="), "no redirect to /login for the replayed cookie");
    });

    // ------------------------------------- L1: cookies and logout ---
    /** Cookies the response deletes (empty value or Max-Age=0) and those it sets. */
    const cookieChanges = (headers) => {
      const lines = headers.getSetCookie();
      const auth = lines.filter((line) => line.split("=")[0].includes("auth-token"));
      const deleted = auth.filter((line) => /^[^=]+=;|max-age=0/i.test(line)).map((line) => line.split("=")[0]);
      return { deleted, set: auth.length - deleted.length };
    };
    /** A session cookie with expires_at in the past, so the proxy must refresh it (as in S3). */
    const expiredCookieOf = (jar) => {
      const name = [...jar.keys()].find((k) => k.includes("auth-token"))?.replace(/\.\d+$/, "");
      const chunks = [...jar.entries()].filter(([k]) => k === name || k.startsWith(`${name}.`)).sort(([x], [y]) => x.localeCompare(y, undefined, { numeric: true }));
      const session = JSON.parse(Buffer.from(chunks.map(([, v]) => v).join("").replace(/^base64-/, ""), "base64url").toString("utf8"));
      session.expires_at = Math.floor(Date.now() / 1000) - 60;
      return `${name}=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
    };
    /** Press "Log out" in the header like a browser without JavaScript. */
    async function submitLogout(baseUrl, cookie) {
      const page = await (await fetch(`${baseUrl}/account`, { headers: { cookie }, redirect: "manual" })).text();
      const form = (page.match(/<form[^>]*>[\s\S]*?<\/form>/g) ?? []).find((html) => html.includes("Log out"));
      if (!form) throw new Error("no Log out form on /account");
      const body = new FormData();
      for (const input of form.match(/<input[^>]*>/g) ?? []) {
        const name = input.match(/name="([^"]*)"/)?.[1];
        if (name) body.append(name, unescapeAttr(input.match(/value="([^"]*)"/)?.[1] ?? ""));
      }
      const response = await fetch(`${baseUrl}/account`, { method: "POST", body, redirect: "manual", headers: { cookie, origin: baseUrl } });
      await response.text();
      return { status: response.status, location: response.headers.get("location") ?? "", headers: response.headers };
    }

    await check("L1a", "revoked session on a protected page: the redirect to /login also deletes the dead cookie, private + no-store", async () => {
      const e = await createTestUser("e");
      const se = browserLikeClient();
      await se.client.auth.signInWithPassword({ email: e.email, password: e.password });
      const token = (await se.client.auth.getSession()).data.session?.access_token;
      const revoked = await admin.auth.admin.signOut(token, "global"); // ends every session of E on the server
      expect(!revoked.error, `revoke: ${revoked.error?.message}`);
      const page = await getPage("/wishlist", expiredCookieOf(se.jar));
      expect(page.status === 307 && page.location.includes("/login?next="), `status ${page.status} → ${page.location}`);
      const changes = cookieChanges(page.headers);
      expect(changes.deleted.length > 0, "the redirect does not delete the dead session cookie, so every request retries the failed refresh");
      const cache = page.headers.get("cache-control") ?? "";
      expect(/private/.test(cache) && /no-store/.test(cache), `cache-control: "${cache}"`);
      return `deleted ${changes.deleted.join(", ")}; cache-control ${cache}`;
    });

    await check("L1b", "logout through the app's own form: redirect home, session cookies deleted, old cookie shows no account", async () => {
      const f = await createTestUser("f");
      const sf = browserLikeClient();
      await sf.client.auth.signInWithPassword({ email: f.email, password: f.password });
      const oldCookie = sf.cookieHeader();
      const result = await submitLogout(app.url, oldCookie);
      expect(result.status === 303 && new URL(result.location, app.url).pathname === "/", `status ${result.status} → ${result.location}`);
      expect(cookieChanges(result.headers).deleted.length > 0, "no session cookie deleted");
      const replay = await getPage("/account", oldCookie);
      // As in L1: the page may answer 307, or 200 with a streamed redirect to /login (redirect inside Suspense).
      expect(!replay.body.includes(f.email), "a copied pre-logout cookie still shows the account");
      expect(replay.status === 307 || replay.body.includes("/login?next="), `old cookie → ${replay.status}, no redirect to /login`);
    });

    await check("L1d", "the email-confirmation route answers private + no-store (checked on its failure path)", async () => {
      const page = await getPage("/auth/confirm?code=not-a-real-code");
      expect(page.status === 307 && page.location.includes("/login?error=confirm"), `status ${page.status} → ${page.location}`);
      const cache = page.headers.get("cache-control") ?? "";
      expect(/private/.test(cache) && /no-store/.test(cache), `cache-control: "${cache}"`);
    });

    // ----------------------- M1: authoritative checks, safe return paths ---
    /**
     * Follow redirects like a browser, including the ones Next.js streams
     * inside a 200 page (<meta id="__next-page-redirect" ... url=...>).
     * Stops after 8 hops: more means a redirect loop.
     */
    async function follow(baseUrl, path, cookie) {
      const hops = [path];
      let deletedSession = false;
      for (let i = 0; i < 8; i++) {
        const response = await fetch(`${baseUrl}${path}`, { redirect: "manual", headers: cookie ? { cookie } : {} });
        const body = await response.text();
        if (cookieChanges(response.headers).deleted.length > 0) deletedSession = true;
        const meta = /<meta[^>]*id="__next-page-redirect"[^>]*>/.exec(body)?.[0];
        const next = response.headers.get("location") ?? (meta ? unescapeAttr(/url=([^"]*)"/.exec(meta)?.[1] ?? "") : "");
        if (!next) return { status: response.status, body: visible(body), hops, loop: false, deletedSession };
        path = new URL(next, baseUrl).pathname + new URL(next, baseUrl).search;
        hops.push(path);
      }
      return { status: 0, body: "", hops, loop: true, deletedSession };
    }
    /** The add form's fields on a game page, captured while the session still works. */
    async function captureAddForm(cookie, gameId) {
      const page = await (await fetch(`${app.url}/game/${gameId}`, { headers: { cookie } })).text();
      const form = (page.match(/<form[^>]*>[\s\S]*?<\/form>/g) ?? []).find((html) => html.includes('name="gameId"'));
      if (!form) throw new Error("no add form on the game page");
      return [...(form.match(/<input[^>]*>/g) ?? [])].flatMap((input) => {
        const name = input.match(/name="([^"]*)"/)?.[1];
        return name ? [[name, unescapeAttr(input.match(/value="([^"]*)"/)?.[1] ?? "")]] : [];
      });
    }
    async function postForm(baseUrl, pagePath, fields, cookie) {
      const body = new FormData();
      for (const [name, value] of fields) body.append(name, value);
      const response = await fetch(`${baseUrl}${pagePath}`, { method: "POST", body, redirect: "manual", headers: { cookie, origin: baseUrl } });
      return { status: response.status, location: response.headers.get("location") ?? "", shown: visible(await response.text()) };
    }
    const hasPasswordField = (body) => body.includes('name="password"');
    const wishlistOf = async (userId) => (await admin.from("wishlist_items").select("game_id").eq("user_id", userId)).data ?? [];

    await check("M1a", "revoked session: /login and /signup show their forms (no loop), pages and the add action refuse it", async () => {
      const h = await createTestUser("h");
      const sh = browserLikeClient();
      await sh.client.auth.signInWithPassword({ email: h.email, password: h.password });
      const cookie = sh.cookieHeader();
      const fields = await captureAddForm(cookie, questId);
      const token = (await sh.client.auth.getSession()).data.session?.access_token;
      const revoked = await admin.auth.admin.signOut(token, "global"); // the access token itself stays valid for up to an hour
      expect(!revoked.error, `revoke: ${revoked.error?.message}`);

      const login = await follow(app.url, "/login", cookie);
      expect(!login.loop, `/login loops: ${login.hops.slice(0, 5).join(" → ")} …`);
      expect(hasPasswordField(login.body), `/login ends at ${login.hops.at(-1)} without a login form`);
      const signup = await follow(app.url, "/signup", cookie);
      expect(!signup.loop && hasPasswordField(signup.body), `/signup: ${signup.hops.slice(0, 5).join(" → ")}`);
      const account = await follow(app.url, "/account", cookie);
      expect(!account.loop && !account.body.includes(h.email) && hasPasswordField(account.body), `/account: ${account.hops.slice(0, 5).join(" → ")}`);
      const add = await postForm(app.url, `/game/${questId}`, fields, cookie);
      expect((await wishlistOf(h.id)).length === 0, `the add action accepted a revoked session (HTTP ${add.status})`);
      return `/login: ${login.hops.join(" → ")}; /account: ${account.hops.join(" → ")}; add refused (HTTP ${add.status})`;
    });

    await check("M1b", "valid user: login skips to account, wishlist or the game; external, self and callback targets fall back", async () => {
      const i = await createTestUser("i");
      const si = browserLikeClient();
      await si.client.auth.signInWithPassword({ email: i.email, password: i.password });
      const cookie = si.cookieHeader();
      const cases = [
        ["/wishlist", "/wishlist"],
        [`/game/${questId}`, `/game/${questId}`],
        ["/login", "/account"],
        ["/signup", "/account"],
        ["/auth/confirm?code=x", "/account"],
        ["https://evil.example/", "/account"],
        ["//evil.example", "/account"],
      ];
      const wrong = [];
      for (const [next, expected] of cases) {
        const result = await follow(app.url, `/login?next=${encodeURIComponent(next)}`, cookie);
        const landed = new URL(result.hops.at(-1), app.url).pathname;
        if (result.loop || landed !== expected) wrong.push(`${next} → ${result.loop ? "loop" : landed}`);
      }
      expect(wrong.length === 0, wrong.join("; "));
      const anonymousSignup = await follow(app.url, "/signup", "");
      expect(hasPasswordField(anonymousSignup.body), "a logged-out visitor does not get the sign-up form");
      return `${cases.length} destinations checked`;
    });

    // L1c needs its own app behind a proxy whose logout endpoint fails. Next
    // allows one `next dev` per folder, so the main app is stopped first.
    // The app's Supabase calls now go through a local proxy that can make
    // chosen endpoints fail (tests/integration/authProxy.mjs).
    const proxy = await startAuthProxy(target.url);
    try {
      app.stop();
      app = await startApp({ supabase: { ...target, url: proxy.url }, cheapSharkBase: fixtures.baseUrl });
      /** Log a new test user in through the proxy; returns the cookie header. */
      const proxiedLogin = async (label) => {
        const user = await createTestUser(label);
        const jar = new Map();
        const client = createServerClient(proxy.url, target.publishableKey, {
          cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (cs) => cs.forEach(({ name, value, options }) => (!value || options?.maxAge === 0 ? jar.delete(name) : jar.set(name, value))) },
        });
        const signIn = await client.auth.signInWithPassword({ email: user.email, password: user.password });
        if (signIn.error) throw new Error(`sign-in through the proxy: ${signIn.error.message}`);
        return { user, cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; ") };
      };

      await check("L1c", "Supabase logout fails: logged out on this device anyway, and the page says remote sign-out is unconfirmed", async () => {
        const { cookie } = await proxiedLogin("g");
        proxy.fail(["/auth/v1/logout"]);
        try {
          const result = await submitLogout(app.url, cookie);
          expect(proxy.calls.failed > 0, "the logout request never reached Supabase");
          expect(cookieChanges(result.headers).deleted.length > 0, `this device is still logged in (no cookie deleted; HTTP ${result.status} → ${result.location})`);
          const landing = await (await fetch(new URL(result.location, app.url), { redirect: "manual" })).text();
          expect(visible(landing).includes("could not confirm"), `landing page ${result.location} does not say the remote sign-out is unconfirmed`);
          return `HTTP ${result.status} → ${result.location}`;
        } finally {
          proxy.fail([]);
        }
      });

      await check("M1c", "Supabase outage: pages say 'try again' (no loop, no account data, session kept); the add action refuses safely", async () => {
        const { user, cookie } = await proxiedLogin("j");
        const fields = await captureAddForm(cookie, questId);
        proxy.fail(["/auth/v1/user", "/auth/v1/token"]); // getUser() and token refresh fail; signatures still verify
        try {
          const problems = [];
          for (const path of ["/account", "/wishlist", "/login"]) {
            const result = await follow(app.url, path, cookie);
            if (result.loop) problems.push(`${path} loops: ${result.hops.slice(0, 4).join(" → ")}`);
            else if (!result.body.includes("not responding")) problems.push(`${path} → ${result.hops.at(-1)} has no 'not responding' message`);
            if (result.body.includes(user.email)) problems.push(`${path} shows the account email`);
            if (result.deletedSession) problems.push(`${path} deleted the session cookie`);
          }
          const add = await postForm(app.url, `/game/${questId}`, fields, cookie);
          if (!add.shown.includes("not responding")) problems.push(`add action: no 'not responding' message (HTTP ${add.status} ${add.location})`);
          if ((await wishlistOf(user.id)).length !== 0) problems.push("add action saved a row without a confirmed user");
          expect(problems.length === 0, problems.join("; "));
          return `${proxy.calls.failed} simulated failures`;
        } finally {
          proxy.fail([]);
        }
      });
    } finally {
      await proxy.close();
    }
  } catch (error) {
    record("SETUP", "test setup", false, error instanceof Error ? error.message : String(error));
  } finally {
    app?.stop();
    await fixtures.close();

    // 4. Clean up and count leftovers.
    const adapter = supabaseCleanupAdapter(admin);
    const report = await cleanUp(adapter, ledger, { skipFirstUser: SIMULATE_CLEANUP_FAILURE });
    console.log(`\nCleanup: deleted ${report.deletedUsers} of ${ledger.userIds.length} test users; snapshot rows checked for game ids ${ledger.gameIds.join(", ")}.`);
    if (report.ok) {
      console.log("Cleanup verified: 0 test rows left.");
    } else {
      record("CLN", "cleanup left test data behind", false, [...report.errors, ...report.remaining].join("; "));
      if (SIMULATE_CLEANUP_FAILURE) {
        const retry = await cleanUp(adapter, ledger);
        console.log(retry.ok ? "(Simulation) leftovers removed afterwards: 0 test rows left." : `(Simulation) still left: ${retry.remaining.join("; ")}`);
      }
    }
  }
}

/* --------------------------------------------------------------- run --- */

if (OFFLINE) await runOffline();
else await runIntegration();

const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed} passed, ${failed} failed.`);
process.exitCode = failed ? 1 : 0;
