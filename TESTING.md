# Testing

Rule for this file: a test is marked **PASS** only if it was actually run, with the date and the environment. Tests that were not run yet are marked **NOT RUN**, never assumed.

## 1. Results so far

### 1.1 Static checks (2026-12-20, Windows 11, Node 24.16, Next.js 16.5.3)

| Check | Command | Result |
|---|---|---|
| ESLint | `npm run lint` | PASS (0 errors, 0 warnings) |
| TypeScript | `npx tsc --noEmit` | PASS |
| Unit tests | `npm test` (Node's built-in test runner; `tests/dealLogic.test.ts`, `tests/validation.test.ts`) | PASS: 50 tests, 0 failures. Buy-or-Wait boundaries, "target reached", zod schemas (game id, search, target price, sign-up), open-redirect guard |
| Production build | `npm run build` | PASS. Routes: `/`, `/search`, `/game/[id]`, `/login`, `/signup`, `/account`, `/wishlist` are partial prerenders (static shell + streamed parts); `/auth/confirm` is dynamic; Proxy is active |

### 1.2 Database policies, on a local Postgres engine (2026-12-20)

Environment: **PGlite 0.6.3 (PostgreSQL 19 compiled to WebAssembly)**, not Supabase. Supabase's roles (`anon`, `authenticated`, `service_role` with BYPASSRLS), its default privileges, `auth.users` and `auth.uid()` were reproduced with a small stub. The three real migration files and `supabase/tests/rls_check.sql` were run unchanged.

| # | Rule checked | Result |
|---|---|---|
| 1 | Sign-up trigger creates a profile per user and copies `display_name` | PASS |
| 2 | Alice sees only her own profile and wishlist; `user_id` defaults to her id | PASS |
| 3 | Alice can update her own display name and target price | PASS |
| 4 | Negative target price rejected (CHECK); only `target_price` is updatable (column GRANT) | PASS (2 checks) |
| 4b | A 51st wishlist item is refused by the database trigger (limit 50) | PASS |
| 5 | Bob cannot read, update or delete Alice's wishlist row or profile | PASS |
| 6 | Bob cannot insert a row owned by Alice; logged-in users cannot write price history or create profiles | PASS (3 checks) |
| 7 | Anonymous visitors cannot query wishlists or profiles or write price history, but can read price history | PASS (4 checks) |
| 8 | Server role can write snapshots; a second observation the same day is ignored | PASS |
| — | Transaction rolled back: 0 test users left afterwards | PASS |
| — | **Mutation check:** with the wishlist policy deliberately weakened to `using (true)`, the script stopped with `FAIL 5: Bob can see Alice's wishlist` | PASS (the test does catch leaks) |

Limitation: PGlite is not Supabase. The same script was therefore also run in the Supabase SQL Editor on 2026-12-20 (test D1): PASS.

### 1.3 Route protection, with a placeholder Supabase address (2026-12-20)

Production build (`npm run build && npm start`) with `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` (no server there). Requests made with `curl`.

| Test | Expected | Result |
|---|---|---|
| `GET /account`, no cookie | 307 → `/login?next=%2Faccount` | PASS |
| `GET /wishlist`, no cookie | 307 → `/login?next=%2Fwishlist` | PASS |
| `GET /wishlist` with a **forged** session cookie (JWT with a fake signature) | 307 → `/login?next=%2Fwishlist` | PASS |
| `GET /login?next=https://evil.example/phish` | hidden `next` field = `/account` (open redirect blocked) | PASS |
| `GET /login?next=//evil.example` | hidden `next` field = `/account` | PASS |
| `GET /login?next=/wishlist` | hidden `next` field = `/wishlist` | PASS |
| `GET /auth/confirm?token_hash=bogus&type=email&next=https://evil.example` | 307 → `/login?error=confirm` | PASS |
| `/`, `/search?q=portal`, `/game/612`, `/login`, `/signup` | 200 | PASS |

### 1.5 Your Supabase project, read-only checks (2026-12-20)

Done with the publishable key only (no data written, no users created).

| Check | Result |
|---|---|
| `.env.local`: `NEXT_PUBLIC_SUPABASE_URL` (https, `*.supabase.co`), `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`) | PASS (values not printed) |
| `.env.local`: `SUPABASE_SECRET_KEY` | First check: missing. Later added (`sb_secret_…`, value not printed). **Must be rotated**: the first key was pasted into a chat, so it is to be replaced with a new one and the old one deleted |
| Auth server reachable (`/auth/v1/health`) | PASS (200) |
| Email provider enabled, sign-ups allowed, **Confirm email ON** (`mailer_autoconfirm = false`) | PASS |
| Tables `profiles`, `wishlist_items`, `price_snapshots` exist | First check: **not yet** (`PGRST205 table not found`). After the migrations were run in the SQL Editor: PASS |
| Anonymous visitor (publishable key, no login) reads `profiles` / `wishlist_items` | PASS: refused, `401 / 42501` |
| Anonymous visitor reads `price_snapshots` | PASS: `200 []` (public, empty) |
| Anonymous visitor inserts a fake price snapshot | PASS: refused, `401 / 42501` |

### 1.4 Existing features, without Supabase configured (2026-12-20, browser, production build)

| Test | Result |
|---|---|
| Home shows top deals + header shows "Log in / Sign up" | PASS |
| `/search?q=witcher` shows 8 results | PASS |
| `/game/612` (LEGO Batman) shows 4 offers and the BUY badge | PASS |
| `/account` redirects to `/login?next=/account`, which says Supabase is not configured | PASS |
| `/signup` says Supabase is not configured (no crash) | PASS |

### 1.6 Visual design ("departure board"), 2026-12-20

Dev server (`next dev`) and production build, built-in browser, real CheapShark data.

| Check | Result |
|---|---|
| Text contrast, every text colour on every background (script, WCAG formula) | PASS: lowest text pair 5.69:1 (wait red on raised); AA needs 4.5:1. Input borders 3.71:1 (AA for controls needs 3:1) |
| Home at 1280 px: carousel with Steam artwork, board with column labels, rarity frames | PASS (screenshot) |
| Home at 360 px: no horizontal scroll (`scrollWidth` = 360), status under price | PASS |
| Carousel: *Next* button → slide 2, counter "2 / 3", dot moves | PASS |
| Carousel: Right-arrow key on the focused track → "3 / 3" | PASS |
| Game page with Steam artwork (Witcher 3, id 332562): banner, status, receipt ($49.99 − $30.00 = $19.99, save $30.00, +$12.90 above low) | PASS |
| Game page without Steam artwork (LEGO Batman, id 612): falls back to the small cover; receipt save $17.50 | PASS |
| Game page at 360 px: exactly one `<h1>`, 0 images without `alt`, 0 tap targets under 44 px, no horizontal scroll | PASS |
| Log-in page at 360 px | PASS (screenshot) |
| Next.js dev overlay: "unstable value Date.now() while prerendering" on the game page | Found during this check (came from stage 2's `after()` call). Fixed by moving it into `components/PriceSnapshotRecorder.tsx` behind `connection()`; overlay clean afterwards |
| Price recording after the fix: open `/game/342756` on the production build | PASS: one new row, `best_price 12.56`, store 1 |
| Unit tests (now 53, incl. rarity bands and savings) | PASS |
| Lint, TypeScript, production build | PASS |
| Integration test on the new build | PASS: 21/21 |

Not checked by me: the logged-in wishlist page in the browser (covered by integration test I4/I5 at HTML level, but not visually), screen-reader use with a real screen reader, and Safari.

### 1.7 Known issues

| ID | Found | Issue | Evidence | Status |
|---|---|---|---|---|
| K1 | 2026-12-20, by the student, manual search | **Search does not understand abbreviations and returns unrelated games.** `/search?q=gta 5` shows "The Bogtavern", "Dragon Song Tavern" and "Seiga Kaku…", not GTA V. | Same results straight from the CheapShark API, so it is their search, not our code: `gta 5` → Bogtavern, Dragon Song Tavern, Seiga Kaku; `gta` → RagTag, Burg Tag, Flying Tank…; `gtav` → Bogtavern, Dragon Song Tavern. CheapShark matches the letters anywhere in the title with spaces removed ("bo**g ta**vern", "amazin**g Ta**oist"). The full name works: `grand theft auto 5` and `grand theft auto v` both return "Grand Theft Auto V Enhanced" first. | Open. Possible fixes (need approval): a small list of common abbreviations expanded before searching (gta → grand theft auto, cod → call of duty, …); ranking results so titles whose *words* start with the query come first; a "No exact match, try the full title" hint when no result contains the query as a whole word. |

## 2. Supabase setup (manual, needed before section 3)

Only you can do these steps (they need your Supabase account).

1. **Create the project.** supabase.com → *New project* → name `gamedeal`, region close to you (e.g. *Central EU (Frankfurt)*). Generate a database password and keep it in a password manager.
2. **Create the tables.** *SQL Editor* → *New query* → paste `supabase/migrations/20261220120000_create_profiles.sql` → *Run*. Repeat for `…120100_create_wishlist_items.sql`, then `…120200_create_price_snapshots.sql` (this order).
3. **Email/password sign-in.** *Authentication → Sign In / Providers → Email*: *Enable Email provider* ON, *Confirm email* ON, *Minimum password length* = **8** (matches our form). Save.
4. **URLs.** *Authentication → URL Configuration*:
   - *Site URL* = `http://localhost:3000`
   - *Redirect URLs* → *Add URL* → `http://localhost:3000/**`
   - After deploying, change Site URL to the Vercel URL and add `https://<your-app>.vercel.app/**`.
5. **Confirmation email.** *Authentication → Emails → Templates → Confirm signup*:
   - *Subject* = `Confirm your GameDeal account`
   - *Message body* = the contents of `supabase/templates/confirm-signup.html`. Save.
6. **Keys.** *Project Settings → API Keys* (the *Connect* button at the top also shows the URL):
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - Publishable key (`sb_publishable_…`) → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - Secret key (`sb_secret_…`; create one named `gamedeal-server` if none exists) → `SUPABASE_SECRET_KEY`

   Copy `.env.example` to `.env.local`, fill these in, then stop and restart `npm run dev`.
7. **Email limits.** Supabase's built-in email sender only delivers to members of your Supabase organisation and has a very low hourly limit.
   - Use **your own email** for the sign-up test.
   - Create the second test user without email: *Authentication → Users → Add user → Create new user*, tick **Auto Confirm User**.
   - For real users later, set up custom SMTP (*Authentication → Emails → SMTP Settings*).

## 3. Tests to run after setup

### 3.0 Test isolation (audit task M9), 2026-12-20

The integration test writes (users, wishlist rows, price snapshots), so since M9 it runs **only against a separate, disposable Supabase project**, never the one in `.env.local`.

| Command | Needs | Writes |
|---|---|---|
| `npm test` | nothing (no account, no network) | nothing |
| `npm run test:offline-app` | nothing: starts the app with Supabase **off** and a local CheapShark stand-in | nothing |
| `npm run test:integration` | `.env.integration` (copy `.env.integration.example`) for a disposable project with the migrations applied | only to that project, then removes it all |

How it is kept away from the live project:
1. **Decide with no network** (`tests/integration/target.mjs`): all four `IT_*` values present; URL is `https://<ref>.supabase.co` or a local Supabase; `IT_DISPOSABLE_CONFIRM` repeats the ref; not the `.env.local` URL or publishable key; no old `APP_URL`. Only the two *public* values of `.env.local` are read.
2. **Read-only preflight**: the secret key works for that URL, the tables exist, and the project has **no accounts except this test's**.
3. **Private app**: the runner starts its own `next dev` with `NODE_ENV=test` (Next.js then does not load `.env.local`), passing the disposable project and a **local CheapShark stand-in** (`tests/integration/fixtures.mjs`) with fixed prices and game ids unique to each run.
4. **Verified cleanup** (`tests/integration/cleanup.mjs`): deletes the run's users and the run's `price_snapshots` rows, then **counts** leftovers; any leftover is listed by id and fails the run (exit 1). `-- --simulate-cleanup-failure` proves this and then removes the leftovers.
5. The SQL test (`supabase/tests/rls_check.sql`) refuses to run unless the project was marked with `create schema gamedeal_disposable;` and has only test accounts.

**Evidence (all actually run, 2026-12-20):**

| Check | Result |
|---|---|
| Guard unit tests (`tests/integrationGuards.test.ts`): missing, blank, unconfirmed, live URL, live key with another URL, `APP_URL`, foreign hosts / paths / plain http, wrong key types, local target | PASS 13/13 |
| Cleanup unit tests with a fake database: clean run; a user left behind; shared snapshot rows left behind; a delete error | PASS 4/4 (both simulated failures → not ok, leftovers named by id) |
| Real runner against 7 bad settings files, with a tripwire that blocks and counts every network call: no file; the live project (confirmed); disposable URL + live key; wrong confirmation; keys missing; `APP_URL` set; well-formed but keys unverifiable | PASS: all 7 **REFUSED, exit code 2**. Cases 1–6: **0 network calls**. Case 7: 1 read-only call (blocked), refused at preflight |
| `npm run test:offline-app` (O1–O6): app in test mode does not load `.env.local` (Next prints `Environments:` when it does); home, search, game page and not-found render the fixture data; offers sorted cheapest first; receipt $49.99 − $12.34 = $37.65; every request answered by an implemented fixture (`/deals`, `/games`, `/stores`) | PASS 6/6, **twice in a row**; `node` process count 4 before and 4 after (the test app is stopped) |
| Unit tests with the network tripwire | PASS 70/70, 0 network calls |
| Lint, `tsc --noEmit`, `npm test`, `npm run build` in a **fresh copy** (only git-visible files, `npm ci`, no `.env.local`) | PASS. Note: on a fresh checkout `tsc` first fails with "Cannot find name 'PageProps'" until `npx next typegen` (or a build) has generated `.next/types` → setup guide (audit task H3) |
| `npm run test:integration` against the disposable project `zlxmiurmpqwjrpnjhpuo` (created by the student; migrations + `supabase/tests/disposable_setup.sql` applied; Confirm email on) | See "Runs against the disposable project" below: **PASS 23/23 three times**, simulation fails as designed |
| `rls_check.sql` guard refuses on the live project | **NOT RUN** (needs the SQL Editor; expected result: error `REFUSED: this project is not marked as disposable`, nothing written) |

**Runs against the disposable project, 2026-12-20:**

| Run | Result |
|---|---|
| First attempt | **REFUSED at preflight** (exit 2, nothing written): `42501` on `wishlist_items`. Finding: this new project gives `service_role` **no automatic rights** on new tables, only what the migrations grant (`select, insert` on `price_snapshots`: all the *app* needs). The older live project most likely had broad default grants, so the old test relied on them unknowingly. Fix: test-only grants in `supabase/tests/disposable_setup.sql` (select on profiles/wishlist_items, delete on price_snapshots); the migrations are unchanged. Preflight now names the missing rights. Relevant to audit task L2 (effective privileges) |
| Run A | 22/23: **I4 FAIL**, "'Target reached' should appear once". Investigation: the HTML also contains React's copy of the page data inside `<script>` tags, so the text appeared twice. I4 now counts visible HTML only and reports both numbers: "badge visible once; 1 more copy inside <script> data". Not an app bug |
| Run 1 (after the I4 fix) | **PASS 23/23**, cleanup verified: 0 test rows left |
| Run 2 (consecutive) | **PASS 23/23**, H1: `best_price 12.34, store 1, day 2026-12-20`; cleanup verified |
| `-- --simulate-cleanup-failure` | **exit 1** as designed: "FAIL CLN cleanup left test data behind (auth user <id>; 2 wishlist_items row(s) of test users; 1 profiles row(s) of test users)". Its follow-up removal first wrongly reported failure ("user not found" for already-deleted users counted as an error); fixed (404 = already gone) and rerun: "leftovers removed afterwards: 0 test rows left", exit 1 |
| Run 3 (after a simulation) | **PASS 23/23**, cleanup verified |
| Whole test project counted after all runs | 0 users, 0 profiles, 0 wishlist rows, 0 price_snapshots rows |

Still **NOT RUN** (owner, SQL Editor): `rls_check.sql` in the test project (expected: Success) and in the live project (expected: `REFUSED: this project is not marked as disposable`).

Not yet covered (other audit tasks): concurrency of the wishlist limit (M7), real browser journeys (M8), a genuinely expired token (S3 still simulates expiry by editing the cookie's `expires_at`).

### 3.0.1 Unknown is not zero (audit task H1), 2026-12-20

**The bug:** `z.coerce.number()` turned `null`, `""` and `false` into 0. A missing price became "Free", won the comparison, met every target and could be stored as a $0 observation. Ratings were keyed by store (two editions at one store collapsed) and the verdict used the highest rating of any deal, even one no longer offered.

**Fix:** `lib/cheapsharkParse.ts` checks each record on its own and each value *before* it becomes a number (price: plain decimal, ≤ 2 decimals, ≤ 999999.99; rating: 0–10). Invalid offers are left out and counted; a missing all-time low or rating is `null`. Ratings are keyed by deal id and only ratings of current offers count. Types changed to `number | null`, so the compiler found every place that assumed a known price.

Fixture games added for this (`tests/integration/fixtures.mjs`): **Glitch** (one `null` price; two editions at one store rated 4 and 7; a stale rating 10 for a deal no longer offered), **Unknown** (only blank/garbage prices, no all-time low), **Freebie** (genuine $0.00, rating 11).

| Check | Before the fix | After |
|---|---|---|
| O7 Glitch: null price ignored, $4.99 wins, ratings 4.0 and 7.0 kept per edition, stale 10 ignored → WAIT | **FAIL** ("Free" shown) | PASS |
| O8 Unknown: no Free, no verdict, no receipt, no $0.00 | **FAIL** (page did not render: one "abc" price broke the whole response) | PASS |
| O9 Freebie: "Free" and BUY; rating 11 not shown | **FAIL** (rating 11 displayed) | PASS |
| O10 Search: "Free" as a word only for Freebie | **FAIL** (Unknown's blank price shown as Free) | PASS |
| O11 Home: invalid prices not on the board; rating 11 not shown | **FAIL** | PASS |
| O2 Home lists the fixture deals | **FAIL** (one bad row discarded the whole list) | PASS |
| Unit tests `tests/cheapsharkParse.test.ts` + 2 new `dealLogic` tests (null/$4.99 → $4.99 and $1 target unmet; blank, whitespace, boolean, negative, NaN/Infinity, 3 decimals, too large rejected; zero is Free and meets a zero target; missing low → null and no BUY; ratings 9 and 4 at one store kept in both orders; unmatched 10 changes nothing; one bad record keeps the rest) | not present | PASS: 93/93 unit tests in total |
| Integration I4 (disposable project): badge only on Quest (12.34 ≤ 15) and Freebie (0 ≤ 0); not on Racer, Glitch ($4.99 > $1) or Unknown ("Price unavailable") | (new) | PASS |
| Integration H3: snapshots Glitch $4.99 @ store 1, Freebie $0.00, **Unknown none** | (new) | PASS |
| `npm run test:integration` twice | | PASS 24/24 both times; cleanup verified |
| Browser, 360 px, fixture app: Unknown page; Glitch page | Found: "Unavailabl" cut off in the large price box → words now use body size | PASS after fix: no horizontal scroll (scrollWidth 360), one `<h1>`, two Store One editions show "Common · 4.0" and "Rare · 7.0" |
| Fresh workspace (`npm ci`, no env files): lint, typegen + tsc, tests, build | | PASS |

Test bugs found on the way (fixed, not app bugs): zod 4 rejects a *missing* key for `z.unknown()` (a deal without a rating would have been dropped; fields are now `.optional()`); the word count for "Free" also matched the title "**Free**bie" (now whole words only, with context in the output).

Not covered here: provider failures and partial batches (audit task M5); stored rows from before this fix are not re-checked (audit task H2 deals with old rows).

### 3.1 Automated integration test (`npm run test:integration`)

Since M9 (section 3.0) the test uses a disposable project, a private app and fixed fixture prices. It creates throwaway, already-confirmed users through the Admin API (no emails are sent; random passwords, never printed), runs the checks below, then deletes everything it created and counts leftovers.

Changes in the M9 version: **F0** (app uses the fixtures, no `.env.local`); W1 adds two fixture games with **fixed** targets (Quest $12.34 vs target $15 → reached; Racer $4.50 vs target $4 → not reached), and I4 checks "Target reached" appears exactly once and "1 reached your target price"; A2 requires the exact code `invalid_credentials`; D6 also checks the refused inserts left no row; **H1** first proves there is no row for the run's game, then polls (≤ 15 s) for exactly one row with price 12.34, store 1 and today's UTC day (fails if the run crosses midnight UTC); **H2** checks later views keep that one row unchanged; **CLN** fails the run if cleanup leaves anything.

The table and results below are from the **earlier version**, run before M9 against the live project with real prices.

| ID | What it checks |
|---|---|
| A1 / A2 / A3 | Log-in works; wrong password refused; unconfirmed user refused (`email_not_confirmed`) |
| D3 | Sign-up trigger created the profile with the display name |
| W1 / W2 | Insert sets `user_id` from the token; the same game twice is refused |
| I1 / I2 / I3 | User B cannot read, change, delete or plant rows of user A (real Data API, real JWTs) |
| D4 / D5 / D6 / D7 | Column grant + CHECK; anonymous access denied; only the server writes price history; 50-item limit |
| P1 / S1 / I4 / I5 / W3 | Protected pages redirect; A's cookie opens `/account` and `/wishlist` (with "Target reached"); B sees an empty wishlist; game page shows the right button |
| H1 | Opening `/game/612` stored exactly one price observation for today |
| S3 | An **expired** access token is refreshed by `proxy.ts` (new cookie in the response) |
| L1 | After logout the session cookie is gone and a replayed old cookie no longer shows the account |

Run 2026-12-20 against the real Supabase project and a local production build (`npm run build && npm start`):

| ID | Result |
|---|---|
| A1, A2, A3 | PASS (A2 error code `invalid_credentials`; A3 `email_not_confirmed`) |
| D3 | PASS |
| W1, W2 | PASS |
| I1, I2, I3 | PASS |
| D4, D5, D6, D7 | PASS |
| P1, S1, I4, I5, W3 | PASS (I4: LEGO Batman best price $2.49 ≤ target $3.00 → "Target reached") |
| H1 | PASS: one row for game 612, `best_price 2.49`, store 15 |
| S3 | PASS: expired token refreshed by `proxy.ts`, new cookie in the response |
| L1 | PASS on the second run (see below) |

**Total: 21 passed, 0 failed. All 3 test users deleted afterwards.**

First run: L1 FAILED. A cookie copied before logout still put the user's email into the page. Investigation (`/account` fetched with the replayed cookie): the **account content was not shown** ("Member since" and display name absent) and the page redirected to `/login`; the email appeared only in the header's `title` tooltip, which comes from the local token check (`getClaims`). The test was checking for the email anywhere on the page, which was too broad; it now checks for account data and the redirect. Known limitation recorded in DECISIONS.md: until the access token expires (≤ 1 hour), a stolen pre-logout cookie still makes the *header* say "Account", and the token itself is still accepted by the Supabase Data API (RLS limits it to that user's own rows).

### 3.2 Manual browser tests

Run with `npm run dev`. Fill in the Result column with PASS/FAIL and the date. The email steps (A1, A4, A5) need your inbox, so only you can run them.

| ID | Steps | Expected | Result |
|---|---|---|---|
| D1 | In the **disposable** project: SQL Editor → `create schema if not exists gamedeal_disposable;` once, then paste `supabase/tests/rls_check.sql` → Run | No error ("Success") | Since M9 the script refuses on an unmarked project. Earlier result, before the guard existed: PASS 2026-12-20 on the real Supabase project: ran to the end with no `FAIL` error (last result row: `set_config = {"role": "anon"}`), so all 15 checks held; rolled back |
| D2 | Table Editor → `profiles`, `wishlist_items`, `price_snapshots` | Each shows RLS enabled | NOT RUN |
| A1 | `/signup` with your email + 8-char password + display name | "Check your email" message | NOT RUN |
| A2 | `/signup` with a 5-char password, or an invalid email | Error under the field; no email sent | NOT RUN |
| A3 | Log in **before** clicking the email link | "Please confirm your email first" | NOT RUN |
| A4 | Click the link in the email | Lands on `/account` logged in, showing email + display name; Supabase → Users shows the user as confirmed | NOT RUN |
| A5 | Click the same link again | `/login` with "link is invalid or has expired" | NOT RUN |
| A6 | Log out, then log in with a wrong password | "Email or password is incorrect." | NOT RUN |
| A7 | Log in correctly from `/login?next=/wishlist` | Redirected to `/wishlist`; header shows Wishlist / Account | NOT RUN |
| S1 | While logged in, reload the page (F5), close and reopen the tab | Still logged in | NOT RUN |
| S2 | DevTools → Application → Cookies | `sb-<ref>-auth-token` cookie present, `SameSite=Lax` | NOT RUN |
| S3 | Stay logged in > 1 hour (access token lifetime), then reload | Still logged in (proxy refreshed the token) | NOT RUN |
| L1 | `/account` → Log out | Back on `/`; header shows Log in; `/account` now redirects to `/login` | NOT RUN |
| P1 | Logged out: open `/account` and `/wishlist` | Redirect to `/login?next=…` | NOT RUN |
| W1 | Logged out: open `/game/612` | "Log in to add this game to your wishlist"; the link returns to the game after log-in | NOT RUN |
| W2 | Logged in as A: `/game/612` → *+ Add to wishlist* | Button turns into "✓ On your wishlist · Remove" | NOT RUN |
| W3 | `/wishlist` → type `abc` as target → *Save* | Red message "Enter a price like 9.99…"; nothing saved | NOT RUN |
| W4 | Target `3` (LEGO Batman costs less) → *Save*, then target `1` | First: green card + "Target reached"; second: badge disappears | NOT RUN |
| W5 | Empty the target → *Save* | "Target price removed." | NOT RUN |
| W6 | *Remove* on the wishlist page | Item disappears; empty state when it was the last one | NOT RUN |
| W7 | Wishlist at 360 px width | Card stacks: cover + title, then target form and Remove; no horizontal scroll | NOT RUN |
| I2 | Log in as B (setup step 7) → `/wishlist` and `/game/612` | B's wishlist is empty; game page offers *Add*, not *Remove* | NOT RUN |
| H1 | With `SUPABASE_SECRET_KEY` set, open `/game/612`, then Table Editor → `price_snapshots` | One row for game 612 with today's date and the best price shown on the page | NOT RUN |
| H2 | Open `/game/612` again | Still one row for today | NOT RUN |
| R1 | Home, search, game page with Supabase configured | Same as section 1.4 | NOT RUN |
