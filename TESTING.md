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
| `.env.local`: `SUPABASE_SECRET_KEY` | First check: missing. Later added (`sb_secret_…`, value not printed). |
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
| K2 | 2026-12-20, M11 check | **The email is not kept after a failed log-in or sign-up.** React resets the form after a Server Action and the email inputs have no `defaultValue`, so the user types the email again. | §3.0.11 | Open (small fix: `defaultValue={state.email}`); not changed because of the feature freeze before submission. |
| K3 | 2026-12-20, H3 check | **Not-found game page without JavaScript is nearly empty.** `notFound()` is reached after streaming has started, so the server HTML carries only the 404 marker and the heading is rendered by JavaScript. Fine in a normal browser (one `<h1>`, search, link home). | §3.0.6 (candidate-2 record) | Open |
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

### 3.0.2 Snapshots dated by observation (audit task H2), 2026-12-20

**Before:** `captured_at` was filled by the database at write time (`default now()`), while the write runs after the response and the price may come from a cache up to 1 hour old. A price fetched at 23:59 UTC and written at 00:01 would have taken the next day's slot.
**Now:** the fetch time (`observedAt`) is stamped inside the cached CheapShark function, shown on the page, carried to the deferred write and stored as `captured_at`; `lib/snapshotPolicy.ts` skips observations older than 15 minutes, more than 1 minute in the future, or invalid. No schema change was needed: `captured_on` is already generated from `captured_at`.

| Check | Result |
|---|---|
| Unit tests `tests/snapshotPolicy.test.ts` with a fixed clock: 23:59 fetch / 00:01 write → earlier day; 00:02 fetch → new day; stored time = observation time 9 minutes later (cache hit); exactly 15 min accepted, 15 min 1 s skipped; 30 s ahead accepted, 5 min ahead skipped; invalid formats and impossible dates skipped | PASS 6/6 (99/99 unit tests in total) |
| Integration H1: `captured_at` of the stored row equals the "Prices checked" time on the page | PASS |
| Integration H4: a second view (cache hit) shows the same time, and the row still matches | PASS (both views `2026-12-20T12:52:57.832Z`) |
| Integration H5 (database, fixed past timestamps written exactly like the app): 23:59 observation written twice → only 10 Jan; 00:02 → own day 11 Jan; two simultaneous writes for 12 Jan → one row whose price and time belong together; a later write leaves it unchanged; 3 rows in total | PASS |
| Offline O12: app whose database is a closed local port → game page 200 with prices; "Could not record price snapshot" logged | PASS. (Missing configuration: O1–O11 run with Supabase off and every page works) |
| `npm run test:integration` twice; `npm run test:offline-app` | PASS 26/26 both times, cleanup verified; offline 12/12 |
| Browser, fixture app, 1280 px and 360 px: "Prices checked 20 Dec 2026, 12:55 UTC" under the price boxes and receipt | PASS, no horizontal scroll at 360 px |
| Fresh workspace (`npm ci`, no env files): lint, typegen + tsc, tests, build | PASS |
| Existing live rows (read-only, public key) | 4 rows, all 2026-12-20 09:53–10:32 UTC, none $0. Documented in DATABASE.md; not changed |

**Not tested at app level:** a *failed background refresh* keeping the old time. It would need waiting 10+ minutes for the cache to go stale. It follows from the design (the time is created only after a successful answer, inside the cached function; a refresh that throws stores nothing) and is covered indirectly: an old time is never stored once it is over 15 minutes (unit test).

### 3.0.3 Keep good results when one lookup fails (audit task M5), 2026-12-20

**Before:** the wishlist loaded every price batch and the store list with one `Promise.all`, so any one failure hid every price; a failed store list also broke the game page and the home board; a timeout, 429 or 5xx on a game page produced the title "Game not found", and in "Add to wishlist" it produced "This game could not be found."; and a failed add never showed its message (the toggle displayed the other form's state).
**Now** four outcomes are kept apart: *found*; *missing* (CheapShark says the id does not exist → 404 / "could not be found"); *unavailable* (provider failure → "Prices could not be loaded" with **Try again**, title "Prices temporarily unavailable", not indexed); and, inside a batch, *absent* (no usable record → "Price unavailable"). Only a confirmed empty offer list says "Not on sale" / "No store is selling this game". Each wishlist batch succeeds or fails on its own (`Promise.allSettled`); store names fall back to "Store #7".

New fixture behaviour (`tests/integration/fixtures.mjs`): ids answering 429, 503 and after 12 s (the app's limit is 10 s); a games "Soldout" (empty offer list) and "Nohistory" (price, no all-time low); 50 generated wishlist games in two batches of 25, the second batch answering 503, one malformed record and one sold-out game in the first; a switch that makes `/stores` fail.

| Check | Before M5 (last commit + new tests) | After |
|---|---|---|
| O13 game page with 429 / 503 / timeout: retry page, title not "not found" | FAIL: title "Game not found", no retry text in the HTML (the error page only appeared in the browser) | PASS: all three show the retry page, title "Prices temporarily unavailable" |
| O5 genuine unknown id → not-found page | PASS | PASS |
| O14 Soldout says "No store is selling…"; Nohistory keeps $6.66 with an unknown low | PASS (already correct after H1) | PASS |
| O15 store list down: offers kept as "Store #1"/"Store #7"; home board keeps its deals | FAIL: the game page errored | PASS |
| O12 database unreachable (H2) on that same app | FAIL as a side effect (page errored before the write) | PASS |
| M1 add form without JavaScript (control: a real game is added) | PASS | PASS |
| M2 add while CheapShark answers 429: "try again" message, nothing saved | FAIL: "This game could not be found." | PASS |
| M3 add for an unknown id: "This game could not be found.", nothing saved | PASS | PASS |
| M4 50-game wishlist: one failed batch + one malformed record | FAIL: every price lost ("00 lost its price") | PASS: 50 listed; 23 priced, 1 "Not on sale" (confirmed empty), 26 "Price unavailable"; notice "25 of 50 current prices could not be loaded." |
| `npm run test:offline-app` | 12 passed, 3 failed | 15/15 |
| `npm run test:integration` | 25 passed, 5 failed (M2, M4, and H1/H2/H4 because the old copy has no H2 code) | 30/30 twice, cleanup verified both times |
| Browser, 360 px: retry page | | PASS: one h1, no horizontal scroll, "Try again" links to the same game |
| Fresh workspace (`npm ci`, no env files): lint, typegen + tsc, 99 unit tests, build | | PASS |

The malformed-record rule itself is also a unit test (`normalizeGameMap` in `tests/cheapsharkParse.test.ts`).

**NOT RUN, manual check:** the add button's error message **with JavaScript on**. The automated test submits the form without JavaScript, where the server renders the message, and that test also passed on the old code, so it cannot tell the toggle fix apart. A browser check needs a signed-in session in the browser pane. Handing it one without putting the session value in the chat was refused by the pane, so it was not done. How to check: sign in, open a game that is not on your wishlist, stop the network (DevTools → Offline) or wait for a CheapShark outage, press **+ Add to wishlist**: a red message must appear under the button.

### 3.0.4 Strict BUY threshold (audit task L3), 2026-12-20

**Before:** the BUY limit was rounded to whole cents before comparing (`round(228 × 1.1) = 251`), so for a $2.28 low a price of $2.51 counted as BUY although the spec says `≤ $2.508`. An old unit test even asserted that result.
**Now** the comparison is `price in cents × 100 ≤ low in cents × 110`, whole numbers on both sides, nothing rounded. BUY is still checked before GOOD DEAL.

| Check (`tests/dealLogic.test.ts`) | Before L3 (old code + new tests) | After |
|---|---|---|
| $2.28 low: $2.50 is BUY, $2.51 is not | FAIL: $2.51 was BUY | PASS |
| $10 low: exactly $11 is BUY, $11.01 is not | PASS (1000 × 1.1 happens to round to exactly 1100) | PASS |
| $2.51 vs $2.28 with rating 9 falls through to GOOD DEAL | FAIL: BUY | PASS |
| Zero low: BUY only at $0; unknown low never BUY; rating boundary 8 / 7.9; BUY beats a low rating; target, rarity, savings tests | PASS | PASS |
| `node --test tests/dealLogic.test.ts` | 15 passed, 2 failed | 17/17 |
| `npm run test:offline-app` (badges rendered from fixtures, incl. O7 WAIT and O9 Free → BUY) | | 15/15 |
| Fresh workspace (`npm ci`, no env files): lint, typegen + tsc, 100 unit tests, build | | PASS |

**NOT RUN:** `npm run test:integration` (L3 changes no database code and no page; the badge rendering is covered by the offline check), and a browser check (no fixture or real game sits between a rounded and an exact limit, so the page would look the same before and after).

### 3.0.5 Narrow effective database rights (audit task L2), 2026-12-20

**Before:** logged-in users had INSERT on every wishlist column, so through the Data API they could choose a row's `id` and backdate `created_at` (RLS only stopped `user_id` from naming someone else); cover URLs had no length limit; and the migrations never revoked anything from `service_role`, so on projects with Supabase's older default privileges the secret key could change prices and read, change or empty every wishlist and profile, and execute the trigger functions.
**Now** (forward migration `20261220130000_narrow_privileges.sql`): column-level insert (`game_id, title, thumb, target_price`), cover ≤ 500 characters, `service_role` limited to `select, insert` on `price_snapshots`. The add action drops a cover over 500 characters instead of failing the add.

Local engine: PGlite with the Supabase role stub (section 1.2), both default styles: **legacy** (new tables fully granted to all API roles) and **none** (newer projects), each with and without `disposable_setup.sql`.

| Check | Before L2 (old migrations + new checks) | After |
|---|---|---|
| `rls_check.sql` PASS 9: ordinary insert gets database id, owner, time; explicit `id`, own `user_id`, `created_at` refused | FAIL 9 "a client chose its own row id" (both default styles) | PASS, all 4 combinations |
| PASS 10: 600-character cover refused; `profiles.created_at` not updatable | not reached | PASS |
| PASS 6 / 7: logged-in and anonymous users cannot update or delete snapshots | not reached | PASS |
| PASS 11: server role cannot change snapshots or write wishlists / profiles | not reached (report shows it could: legacy defaults gave it every right) | PASS |
| Mutation: the `service_role` revoke removed from the migration | | stops with FAIL 11 (the check catches it) |
| `privileges_report.sql`, legacy defaults | `service_role`: all 7 rights on all three tables, EXECUTE on both trigger functions; `authenticated`: INSERT on the whole wishlist table | `service_role`: `price_snapshots` INSERT, SELECT only, no EXECUTE; `authenticated`: INSERT on 4 columns only |

Hosted, disposable test project (`npm run test:integration`), effective rights asked through the Data API (check L2a):

| Check | Before L2 (test project without the new migration) | After |
|---|---|---|
| L2a `anon` | `price_snapshots: select` only ✔ | PASS: `price_snapshots: select` only |
| L2a `authenticated` | FAIL: wishlist also allows `insert(id)`, `insert(created_at)`; `insert(user_id)` stopped only by RLS | PASS: profiles `select, update(display_name)`; wishlist `select, insert, update(target_price), delete` (explicit id / user_id / created_at: permission denied); snapshots `select` |
| L2a `service_role` | already only the test-only rights (`select` on profiles / wishlist, `select, insert, delete` on snapshots): this newer project's defaults grant it nothing | PASS: unchanged (snapshots `select, insert` + the test-only rights re-granted by `disposable_setup.sql`) |
| L2b 600-character cover refused | FAIL: accepted | PASS: `23514`, nothing saved |
| W1 database-assigned id and `created_at` | PASS | PASS |
| H1 the app's server writer stores a snapshot on a fixture game | PASS | PASS (12.34, store 1, today's UTC day) |
| M1 the real add form (server action) still adds a game under the column grant | PASS | PASS |
| Whole run | 29 passed, 3 failed (L2a, L2b, and I5 as a side effect of the accepted L2b row; L2b now removes such a row at once) | **32/32 twice**, cleanup verified both times |

Test project, applied by the owner in the SQL Editor on 2026-12-20: the migration, then `disposable_setup.sql` again (success), then `rls_check.sql`: finished without error (the editor showed the last result row, `set_config`; any FAIL would have stopped it with an error). Then `npm run test:integration` twice, by the agent.
**Hosted settings, live project: unverified, NOT RUN.** The migration is not applied there and its effective rights are not recorded; nothing was written to it. Step-by-step instructions (read-only report before and after, a pre-check, apply, smoke test): DATABASE.md, "Applying the L2 migration to the live project".

Also run: fresh workspace (`npm ci`, no env files) lint, typegen + tsc, 100 unit tests, build: PASS. `npm run test:offline-app`: 15/15.

### 3.0.6 Reproducible setup and submission (audit task H3), 2026-12-20

**Before:** `README.md` was the create-next-app starter. On a fresh clone of the last commit (`eeb60db`) its only instruction, `npm run dev`, fails (`'next' is not recognized`): nothing says to install, configure the environment or create the database. Also, a commit of only the tracked files (forgetting the new ones) fails the type check (`Cannot find module './snapshotPolicy'`), while `npm test` still reports success with 94 instead of 100 tests.

**Inventory (2026-12-20, working tree):**

| Group | Paths |
|---|---|
| **New files the next commit must add** | `lib/snapshotPolicy.ts` (H2, imported by `lib/priceHistory.ts`), `tests/snapshotPolicy.test.ts` (H2), `supabase/migrations/20261220130000_narrow_privileges.sql` (L2), `supabase/tests/privileges_report.sql` (L2) |
| Changed tracked files | H2/M5/L3/L2 code, tests and docs (see `git status`), plus `README.md`, `package.json`, `.gitignore`, `AGENTS.md` (H3) |
| Excluded (ignored) | `.env.local`, `.env.integration`, `node_modules/`, `.next/`, `tsconfig.tsbuildinfo`, `next-env.d.ts`, `.idea/`, `.vs/`, and since H3 `.vscode/`, `.claude/launch.json`, `.claude/settings.local.json` |
| Templates | `.env.example`, `.env.integration.example`: placeholders only |
| For the owner to decide | `@supabase/server` is in `dependencies` but imported nowhere; five starter images in `public/` (`file`, `globe`, `next`, `vercel`, `window` `.svg`) are unused; `.claude/settings.json` is tracked on purpose (shared rule that blocks AI commits) |

**Secret scan** (working tree, 90 files, and the whole git history; values compared, never printed): no real key or the live project's ref appears anywhere; no `.env` file was ever committed. Key-shaped strings are readable placeholders or fakes (`sb_secret_your_…`, `…disposable…`, `never_read`, `unreachable`). The only real identifier is the **test** project's ref in this file, which is not secret (useless without its keys).

**Candidate reproduction** (clean copy of tracked + required new files, no `node_modules`, `.next` or private env files; following the new README):

| Step (README section) | Result |
|---|---|
| `npm ci` (2) | PASS, 368 packages from the lockfile |
| `cp .env.example .env.local` (3.1), Supabase values left empty | done |
| `npm run lint` (5) | PASS |
| `npm run typecheck` (5) | PASS |
| `npm test` (5) | PASS, 100/100 |
| `npm run build` (4) | PASS, 11/11 pages |
| `npm start` demo (4, 6): `/`, `/search?q=portal`, `/game/612`, `/login`, `/signup`, `/wishlist` | PASS: all HTTP 200, one `<h1>` each, live prices shown; login and wishlist say "Accounts are not available: Supabase is not configured on this server", as section 6 states |

**Candidate `candidate-1`, 2026-12-20.** The owner committed and tagged it; commit `326f81387b7e6704fd312ce40fa31582bf3af059` ("fix: snapshot timing, partial lookup failures, strict BUY rule, narrowed DB privileges; reproducible setup docs"), 28 files including the four new ones, no attribution lines. The tag and `main` on GitHub point to the same commit. Cloned **from GitHub** at the tag into an empty folder (no `node_modules`, `.next` or private env files), then README sections 2–5:

| Step | Result |
|---|---|
| `npm ci` | PASS, 368 packages |
| `cp .env.example .env.local` (Supabase values empty) | done |
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npm test` | PASS, 100/100 |
| `npm run build` | PASS, 11/11 pages |
| `npm start`: `/`, `/search?q=portal`, `/game/612`, `/login`, `/signup`, `/wishlist` | PASS: all HTTP 200, one `<h1>` each |

Not covered by this check: features that need Supabase (sign-up, wishlist, price history) were verified separately against the disposable project (sections 3.0–3.0.5), not from this clone.

**Candidate `candidate-2`, 2026-12-20.** Commit `de7af7b7e6935207d4cbc53df40db8daa64ad635` (M7, M6, L1, M1; 30 files including the six new ones). Tag and `main` on GitHub pointed to it. Cloned from GitHub at the tag into an empty folder (95 tracked files; only the two `.example` env files), no env file created:

| Step | Result |
|---|---|
| `npm ci` | PASS, 368 packages |
| `npm run lint` / `npm run typecheck` | PASS / PASS |
| `npm test` | PASS, 128/128 |
| `npm run build` | PASS, 11/11 pages |
| `npm start`: `/`, `/search?q=batman`, `/game/612`, `/login`, `/signup` | PASS: HTTP 200, one `<h1>` each |
| `npm start`: `/account`, `/wishlist` (Supabase off, so logged out) | PASS: streamed redirect to `/login?next=…` |
| `npm start`: `/game/999999999` | PASS in a browser: "We couldn't find that page", one `<h1>`. The server HTML carries only the 404 marker; the heading is rendered by JavaScript, so without JavaScript this page is nearly empty (known, not changed by this candidate) |
| `npm run test:offline-app` | PASS, 15/15 |

Supabase features of this candidate were verified against the disposable project: `npm run test:integration` 44/44, twice (sections 3.0.7–3.0.10). The *closeout* (public URL, deployed revision = tested revision, final evidence from M3, M8, M10, M11) comes at the end of the plan (P5).

### 3.0.7 Wishlist limit: safe retries and owner-only counting (audit task M7), 2026-12-20

**Before:** the limit trigger counted before anything else. A game already on a full list was answered "list full" (the app showed "Your wishlist is full") instead of "already there"; two parallel adds of the same game at 49 gave one success and one "full". The trigger also counted whatever list `user_id` named, without checking it was the caller's.
**Now** (forward migration `20261220140000_wishlist_limit_retry_safe.sql`): owner check → per-user lock (unchanged) → "already on the list?" → count. The add action answers a duplicate with "Already on your wishlist." (success).

Local engine (PGlite, section 1.2; one connection, so no parallel transactions here):

| Check (`rls_check.sql`) | Before M7 | After |
|---|---|---|
| PASS 12: at 50, re-adding an existing game → `unique_violation`, target kept | FAIL 12 "re-adding an existing game at 50 was reported as 'wishlist full'" | PASS |
| PASS 13: the trigger refuses another user's list the same way, short or full (as table owner with Bob's identity, so only the trigger is tested) | FAIL 13 "the trigger let Bob add to Alice's short list" | PASS |
| All other checks (1–11, 4b) | PASS | PASS, 23 PASS lines in each of the 4 setups (legacy / no default privileges, with / without test setup) |
| Function grants after `create or replace` | none for API roles | still none (report) |
| Report row `setting` (isolation level) | | `read committed`; a role override is listed when present (checked with a scratch override) |

Hosted test project, `npm run test:integration`. Parallel requests are separate HTTP requests, each its own database transaction under PostgREST's default isolation (READ COMMITTED):

| Check | Before (old trigger in the test project) | After |
|---|---|---|
| M7a 49 games + two different games in parallel: one added, one "full", 50 rows (10 rounds) | PASS 10/10 (the lock already works) | PASS 10/10 (both runs) |
| M7b a parallel request that fails and rolls back leaves nothing; the other is added (5 rounds) | PASS 5/5 | PASS 5/5 (both runs) |
| M7c the same game twice in parallel at 49: one row | FAIL: answers `23514/ok` (the loser was told "full") | PASS (both runs) |
| M7d full list, real add form: existing game → "Already on your wishlist." with target kept; new game → "Your wishlist is full (50 games)" | FAIL: no "already" message | PASS (both runs) |
| M7e another user's list (A: 5 games, D: 50) refused identically | PASS (`permission denied`, the L2 column grant) | PASS (`permission denied`) |
| I1–I3 two-user policy checks | PASS | PASS |
| Whole run | 34 passed, 3 failed (M7c, M7d, and H3 because the M7 block first opened Glitch's page; the block now runs after H3) | **44 passed, 0 failed, twice** (with the M6, L1 and M1 checks; cleanup verified: 0 test rows left) |

The "after" column was run on 2026-12-20 after the owner applied `supabase/migrations/20261220140000_wishlist_limit_retry_safe.sql` in the test project (SQL Editor; check query `m7_applied = true`). The live project was migrated the same day (L2, then M7; before/after rights check in DATABASE.md). **Not done in this task:** two transactions held open side by side on direct database connections (showing the second one waiting on the lock). That needs a direct Postgres connection string for the test project and a Postgres client package, neither of which is set up; the parallel-request rounds above are the evidence instead.

Also run: fresh workspace (`npm ci`, no env files) lint, typecheck, 100 unit tests, build: PASS. `npm run test:offline-app`: 15/15.

### 3.0.8 Wishlist feedback that follows the last action (audit task M6), 2026-12-20

**Before:** the game page's Add/Remove control picked its message from whichever button was on screen, showed errors only, kept an old error visible while a retry was running, and rebuilt the button when it flipped, so keyboard focus fell back to the page. The wishlist page's error area was only inserted after a failure, so screen readers could miss the first one.
**Now:** every action result carries the server time it was produced (`lib/actionFeedback.ts`, unit-tested), and the control shows the newest result, success or error. While a request runs the message is cleared and the button says "Adding…" / "Removing…". The button keeps the same DOM element in both states and uses `aria-disabled` (a really `disabled` button loses focus) plus an `onSubmit` guard against double presses. All three wishlist forms have an always-present `role="status"` message area.

Browser check, in-app browser, `next dev` against the disposable project, one throwaway user (list filled to 50 by a helper, cleaned up afterwards: "cleanup ok=true deletedUsers=1"). "Focus" is where keyboard focus was after the result arrived; "announced" counts changes of the status area.

| Step | Before | After |
|---|---|---|
| 1. Add on a full list (50) | "Your wishlist is full (50 games)…", Add still offered; focus lost (BODY) | same message, Add still offered, announced once; **focus stays on the button** |
| 2. One game removed elsewhere, Add again | added, button flips to Remove; **no message** at all; focus lost | "Added to your wishlist." announced once; focus stays on the (same) button |
| 3. Remove with a tampered game id | "This game could not be found."; still on the list | same, still on the list (checked in the database) |
| 4. Retry Remove with the real id | old error stays visible while pending | while pending: "Removing…", message empty; then "Removed from your wishlist.", button flips, focus stays |
| Double press on Add (2 clicks 50 ms apart) | — | one result only ("Added to your wishlist."); a second request would have answered "Already on your wishlist." |
| Reload after step 4 | — | Add shown, no leftover message; database agrees (not on the list) |
| Real keyboard: Enter on the focused Add button | — | added; focus on "Remove"; "Added to your wishlist." |
| Wishlist page: Remove with a tampered id | (not checked before) | own error under that game, game stays, focus stays on Remove |
| Wishlist page: Save target 11.50 | (not checked before) | "Saving…" while pending, then "Target price saved.", focus stays on Save, database 11.5 |

Not explained: in the "before" run, one retry after a tampered remove showed neither a change nor an error; the next press worked. It did not happen again after the change, but the cause (most likely my own DOM edit racing a pending action) was not proven. **NOT RUN:** a real screen reader (NVDA / VoiceOver); the announcement count above comes from watching the status area's content. Without JavaScript the forms still post normally (integration checks M1–M3 and M7d use the no-JS path).

### 3.0.9 Session cookies through redirects, honest logout (audit task L1), 2026-12-20

**Before:** when a session could not be refreshed (for example it was revoked), Supabase deleted the dead cookie on the normal response, but the proxy then built a fresh redirect to /login **without** those deletions, so the browser kept sending the broken session. Deleting responses had no `Cache-Control`. Log out ignored Supabase's answer. The server Supabase client silently swallowed every cookie-write error, not only the expected one in Server Components.
**Now:** the proxy copies every cookie change and a `private, no-store` header onto whatever it returns, including the login redirect; the confirm route is `no-store` too. Log out always ends the session on this device and, if Supabase does not confirm the server-side sign-out, lands on `/login?signout=unconfirmed` with a notice that says exactly that. Only Next's "Cookies can only be modified…" error is ignored; any other cookie-write failure is logged by type only and fails the request.

Hosted test project, `npm run test:integration`. For L1c the app talks to Supabase through a local forwarding proxy that answers 503 for `/auth/v1/logout` (`tests/integration/authProxy.mjs`).

| Check | Before (old code, same tests) | After |
|---|---|---|
| L1a revoked session on /wishlist: redirect to /login also deletes the dead cookie; private, no-store | FAIL: "the redirect does not delete the dead session cookie" | PASS (cookie deleted; `private, no-cache, no-store, must-revalidate, max-age=0`) |
| L1b log out through the app's own form: 303 to /, cookie deleted, old cookie shows no account | PASS (control) | PASS |
| L1c Supabase logout answers 503: still logged out here; page says remote sign-out unconfirmed | FAIL: lands on / with no notice | PASS (303 → /login?signout=unconfirmed) |
| L1d confirm route answers private + no-store (failure path) | FAIL: no Cache-Control | PASS |
| S3 (expired token refreshed), L1 (client logout) | PASS | PASS |
| Whole run | 36 passed, 5 failed (L1a, L1c, L1d + M7c, M7d) | 39 passed, 2 failed (M7c, M7d: waiting for the M7 migration, section 3.0.7); after the migration 44/44, twice |

**NOT RUN:** the success path of /auth/confirm (it needs a real confirmation token; only the failure path was requested). An unexpected cookie-write failure was checked by reading the code, not by a test: forcing `cookies().set` to fail inside a running Next server would need a test-only hook in production code.

### 3.0.10 Authoritative session checks and safe return paths (audit task M1), 2026-12-20

**Before:** /login and /signup decided "already logged in" from the cookie alone (`getClaims`, a local signature check), while protected pages asked the Auth server (`getUser`). A revoked session therefore bounced /login → /account → /login forever, and so did every protected page whenever Supabase was unreachable, because "no answer" was treated as "logged out". Return destinations allowed any same-site path, including /login, /signup and /auth/confirm.
**Now:** `lib/auth.ts` answers logged-in / logged-out / **unavailable** (`lib/supabase/authErrors.ts` tells an outage from a rejected session; unit-tested). Login and sign-up skip their forms only for a session the server confirmed. Protected pages, the game-page button and each of the three wishlist actions handle "unavailable" with a "try again" message instead of a redirect, and keep the session. The proxy does not send anyone to /login when Supabase could not be reached. `safeNextPath` accepts only /account, /wishlist and /game/<valid id>. The header still uses the cheap cookie check, but only to choose which links to show.

Hosted test project, `npm run test:integration`. M1c uses the local forwarding proxy, answering 503 for `/auth/v1/user` and `/auth/v1/token` (an outage; signatures still verify, as they do locally in a real outage).

| Check | Before (old code, same tests) | After |
|---|---|---|
| M1a revoked session (refresh token revoked, access token still valid): /login and /signup show their forms; /account ends at the login form without the email; the add action saves nothing | FAIL: "/login loops: /login → /account → /login?next=%2Faccount → /account → …" | PASS (/login shows the form at once; /account → /login?next=%2Faccount; add refused, HTTP 303) |
| M1b valid user: `/login?next=` /wishlist and /game/<id> lead there; /login, /signup, /auth/confirm?code=x, https://evil.example/ and //evil.example lead to /account; a logged-out visitor gets the sign-up form | PASS (control: the old code also ended on /account, by a second redirect) | PASS (7 destinations) |
| M1c outage: /account, /wishlist and /login say "not responding" with no loop, no email, no session cookie deleted; the add action answers "not responding" and saves nothing | FAIL: all three pages loop; the add action redirects to /login | PASS |
| Whole run | 37 passed, 7 failed (M1a, M1c, L1a, L1c, L1d + M7c, M7d) | 42 passed, 2 failed (M7c, M7d: waiting for the M7 migration); after the migration 44/44, twice |

Unit tests (`tests/validation.test.ts`, `tests/authErrors.test.ts`): the new return-path cases run against the **old** `safeNextPath` fail 12 of 52 (it accepted "/", "/login", "/signup", "/login?next=/wishlist", "/auth/confirm…", "/api/anything", "/search?q=x", "/game/012", "/game/abc", "/game/612/extra", "/wishlist?x=1"); with the new one all pass.

Independent checks are unchanged and still tested: P1 (proxy), S1/I4/I5 (pages), M1a (a revoked session is refused by the action even though the cookie's signature is valid), I1–I3 and M7e (the database refuses other users' rows whatever the app does).

**NOT RUN:** an outage in which the signing keys (JWKS) cannot be fetched either. The proxy would then treat the visitor like the outage above (no redirect) and the page would show "not responding"; this follows from the code but was not simulated.

Also run for M6, L1 and M1 together: fresh workspace (tracked + new files only, no env files, `npm ci`) lint, typecheck, 128 unit tests, build: PASS. `npm run test:offline-app`: 15/15.

### 3.0.11 Final UX verification and submission checks (audit tasks M11, H3), 2026-12-20

No code was changed for this section. Production build (`npm run build` + `npm start`, code = `candidate-2`) with the live project's public settings, in the in-app browser (Chromium) and Microsoft Edge 159 (headless, for Lighthouse). Only pages that need no login were checked here; the logged-in pages were checked in §3.0.8 at the browser pane's default width only.

**Layout** (horizontal scroll = page wider than the window):

| Page | 360 px | 768 px | 1280 px |
|---|---|---|---|
| `/`, `/search?q=batman`, `/game/612`, `/login`, `/signup`, `/game/999999999` (not found) | PASS: no horizontal scroll, one `<h1>` each | PASS: same | PASS: same |

**Keyboard and focus** (home page, 12 × Tab from the top): order skip link → logo → Log in → Sign up → search field → Search → carousel → its three deal links → Previous / dot buttons; every stop showed a 2 px solid yellow (#F5C518) outline: PASS.

**Form feedback** (sign-up, password "abc"): the server answers "Password must be at least 8 characters." under the field, linked by `aria-describedby`, `aria-invalid="true"`, focus on the password field: PASS. Found: the **email field is emptied** after the failed submit (K2).

**Lighthouse 13.9.1** (Edge 159 headless, local production server):

| Page | Form factor | Performance | Accessibility | Best Practices | SEO |
|---|---|---|---|---|---|
| `/` | mobile / desktop | 99 / 100 | 100 / 100 | 100 / 100 | 100 / 100 |
| `/game/612` | mobile / desktop | 99 / 100 | 100 / 100 | 100 / 100 | 91 / 91 |
| `/login` | mobile / desktop | 100 / 100 | 100 / 100 | 100 / 100 | 60 / 60 |

SEO notes: `/login` fails only "is-crawlable", because log-in pages are `noindex` on purpose. `/game/612` fails only "meta-description": the description exists, but Next.js 16 streams metadata into `<body>` for normal browsers and Googlebot (which runs JavaScript) and puts it in `<head>` only for HTML-limited bots; checked with `curl`: a browser and Googlebot user agent get it after `</head>`, `facebookexternalhit` gets it inside `<head>`. Local results on a fast machine; a deployed site would score differently.

**Submission checks (H3):**
- Code since `candidate-2`: only documentation files changed (`git diff --name-only de7af7b HEAD`).
- Fresh GitHub clone of `candidate-2`: see §3.0.6.
- Secrets: the real values from `.env.local` and `.env.integration` were searched (without printing them) in all tracked files and the whole git history: 0 matches. Only `.env.example` and `.env.integration.example` are tracked; the only key-like strings are test placeholders (`sb_secret_disposable_example`, `sb_secret_unreachable`).
- An error "blocking-prerender-current-time" seen in a `next dev` terminal points to `app/game/[id]/page.tsx` code from commit `eeb60db`, which has since moved to `components/PriceSnapshotRecorder.tsx`; it was not reproduced in this session. NOT RUN: a fresh `next dev` check for it.

**NOT RUN:** logged-in pages at 360 and 768 px; a real screen reader; Safari / Firefox; Lighthouse on a deployed site.

### 3.0.12 SEO and security additions, 2026-12-20

Code changed after `candidate-2`: `app/sitemap.ts`, `app/robots.ts`, JSON-LD on game pages (`lib/structuredData.ts`), `htmlLimitedBots` and security headers (`next.config.ts`), rate limiting (`lib/rateLimit.ts`, `lib/requestLimits.ts`), session cookie flags (`lib/supabase/config.ts`). Decisions: DECISIONS.md.

| Check | Result |
|---|---|
| `npm run lint`, `npm run typecheck` | PASS |
| `npm test` | PASS: 136 tests (128 before + 5 JSON-LD + 3 rate limiter) |
| `npm run build` | PASS; `/robots.txt` static, `/sitemap.xml` prerendered, revalidated every 10 min |
| `curl /game/612`: `name="description"` before `</head>` | PASS (was after `</head>`, §3.0.11); also on `/` and `/login` |
| JSON-LD on `/game/612` | PASS: `Product` + `AggregateOffer` USD, low 2.49, high 3.00, 4 offers (the page's valid offers); `<` escaped (unit test with a `</script>` title) |
| `/robots.txt`, `/sitemap.xml` | PASS: disallows /account, /wishlist, /login, /signup, /search, /auth/; sitemap = home + 9 game pages from the top deals |
| Response headers on `/` | PASS: CSP (no `'unsafe-eval'` in production), X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy; no `X-Powered-By` |
| Browser (in-app Chromium, production build): `/`, `/game/612`, `/login`, `/wishlist` logged out (→ login) | PASS: no console messages; all images loaded (home 23 images from 4 hosts, game page 5 from 2). Control: an `http:` image added by hand was blocked and reported in the console, so CSP violations do show up |
| Log-in rate limit (11 submits within a minute, invalid email so Supabase is never called) | PASS: 1–10 field errors, 11th "Too many attempts in a short time…" |
| Lighthouse 13.9.1 SEO (Edge headless, local production) | `/game/612` **100** (was 91), `/` 100 |
| Integration test (disposable project), from a copy of the working tree because a `next dev` was already running in the project folder | PASS 44/44 twice; second run with a new S3 assertion: the refreshed session cookie is `HttpOnly` and `SameSite=Lax`; cleanup 0 rows |

**NOT RUN:** logged-in wishlist page in the browser with the CSP (its covers use the same image hosts as the home page); wishlist rate limit end-to-end (unit-tested only); `Secure` cookie flag (needs an https site); a fresh GitHub clone of this revision.

### 3.0.13 Live deployment on Vercel, 2026-12-20

Commit `5a59447` (the change in §3.0.12) pushed to `main`; Vercel built it for production at https://game-deal-brown.vercel.app with `SITE_URL=https://game-deal-brown.vercel.app` (Production environment only). Checked from outside with `curl` and the in-app Chromium browser, logged out.

| Check | Result |
|---|---|
| GitHub `main` (`git ls-remote`) | PASS: `5a59447` |
| `SITE_URL` reached the build | PASS: canonical link is `https://game-deal-brown.vercel.app`; no `localhost:3000` in the home page; the CSP ends with `upgrade-insecure-requests` (added only when `SITE_URL` is https) |
| Response headers on `/` | PASS: CSP without `'unsafe-eval'`, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy; no `X-Powered-By` |
| `/robots.txt` | PASS: same disallow list as §3.0.12; `Sitemap: https://game-deal-brown.vercel.app/sitemap.xml` |
| `/sitemap.xml` | PASS: home page and game pages, all with the public address |
| JSON-LD on `/game/340618` | PASS: `Product` with the public `url` |
| `/wishlist` logged out | PASS: 307 → `/login?next=%2Fwishlist` |
| Browser console on `/`, `/login`, `/game/340618` | **FAIL** on `/` and `/login`: React error #418 (hydration mismatch) on every load; React then redraws the page in the browser and it still works. `/game/340618`: no error. Not seen on the local production build (§3.0.12). |

**Hydration error, likely cause (not confirmed):** `htmlLimitedBots: /.*/` (§3.0.12) makes Next.js treat every browser as an HTML-limited bot, and with Cache Components such requests "skip the prerendered shell" (Next.js streaming guide). On Vercel, `/` and `/login` are served from the CDN's prerendered copy (`X-Vercel-Cache: HIT` / `PRERENDER`), so the HTML and the browser's render can disagree; `next start` has no such cache, which would explain why the local check was clean. Confirming it needs a deploy without that setting.

**NOT RUN on the deployed site:** log-in, wishlist, target price and log-out; sign-up confirmation email link (needs the Supabase *URL Configuration* for the public address, set by the student, not checked here); `Secure` cookie flag; rate limits; Lighthouse.

### 3.0.14 Bug fix: hydration error on Vercel (controlled experiment), 2026-12-20

Change: `htmlLimitedBots: /.*/` removed from `next.config.ts` (back to the Next.js default list); nothing else changed. Working tree = `candidate-3` (`5a59447`) + this one change (+ documentation). Why this is the suspect: §3.0.13. The bug only showed on Vercel, so the deciding check is a Vercel deployment (steps below).

Local results (Windows 11, Node 24.16, Next.js 16.5.3):

| Check | Result |
|---|---|
| `npm run lint`, `npm run typecheck` | PASS |
| `npm test` | PASS: 136/136 |
| `npm run build` | PASS: 13/13 pages, same route table as §3.0.12 |
| `npm run test:offline-app` (scratch copy, because a `next dev` was running in the project folder) | PASS 15/15 |
| `npm run test:integration` (disposable project, same scratch copy) | PASS 44/44; cleanup 0 rows |
| Browser console, local production build (`next start`): `/`, `/login`, `/signup`, `/game/340618`, `/search?q=hollow`, `/wishlist` logged out | PASS: no React errors (this was also clean before the fix, so it cannot prove the fix) |
| Metadata position (`curl`, `next start`) | `/` and `/login`: in `<head>` for every user agent (their metadata is static). `/game/340618`: in `<head>` for Bingbot and facebookexternalhit; after `</head>` (streamed) for a Chrome user agent and Googlebot, i.e. as in §3.0.11 |
| Headers, JSON-LD, robots.txt, sitemap.xml | Unchanged (PASS) |

Expected and accepted: Lighthouse SEO on game pages back to 91 ("meta-description", §3.0.11); not re-run.

**Vercel verification (to be filled in after the deploy):**

| Check | Result |
|---|---|
| Preview deployment of the fix: browser console on `/`, `/login`, `/game/<id>` | NOT RUN |
| Production after the merge: browser console on `/`, `/login`, `/game/<id>` | NOT RUN |
| Production: canonical, robots.txt, sitemap.xml, headers as in §3.0.13 | NOT RUN |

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
