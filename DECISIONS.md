# Design decisions

One line per decision: what was chosen and why. Feeds the report's "selection of techniques" section.

- CheapShark is called only from `lib/cheapshark.ts`, marked `import "server-only"`, so the build fails if a Client Component ever imports it and the browser never talks to the external API.
- Responses are cached with `"use cache"` + `cacheLife({ revalidate: 600 })` instead of `fetch(..., { next: { revalidate: 600 } })`, because this project runs Next.js 16 with Cache Components, where the old fetch option no longer caches; the 10-minute lifetime is the same.
- The store list is cached for a day (`cacheLife("days")`) because store names and logos almost never change, which saves one API call per page.
- Every request sends a descriptive `User-Agent` (configurable via `CHEAPSHARK_USER_AGENT`) because CheapShark rejects generic clients with HTTP 400.
- CheapShark responses are validated with zod as well as user input, so unexpected API changes fail loudly in one place and prices become real numbers instead of strings.
- User input (`?q=`, `[id]`) is validated twice: pages use `safeParse` to show friendly messages, and `lib/cheapshark.ts` uses `parse` as a second line of defence before building any URL.
- Game ids must be positive integers (`/^[1-9]\d{0,9}$/`); anything else returns the 404 page without calling CheapShark.
- Buy-or-Wait rule lives in a pure function in `lib/dealLogic.ts` so it is easy to explain, test and reuse later on the wishlist.
- Buy-or-Wait compares prices in whole cents, because floating-point maths makes `2.28 × 1.1 = 2.5080000000000005`.
- "GOOD DEAL" uses the highest Deal Rating among the game's current offers, because CheapShark's rating also weighs store and reviews, so the best-rated offer is not always the cheapest one.
- Deal Rating comes from an extra cached `/deals?title=…&exact=1` lookup, because the game-details endpoint does not include it; if that lookup fails the page still works and the badge falls back to BUY/WAIT only.
- Store links use CheapShark's `/redirect?dealID=` URL, as CheapShark asks API users to do, with `rel="nofollow noopener noreferrer"`.
- Home and search pages catch CheapShark errors inline and show a message, so the search bar stays usable when the API is down; the game page uses a route `error.tsx` with a Try again button because the page is useless without its data.
- Loading states: `<Suspense>` with skeletons on home and search (so the heading and search bar render immediately), `loading.tsx` on the game page (whole page depends on one request).
- Search results use `<Suspense key={query}>` so the skeleton shows again for every new search instead of leaving old results on screen.
- Search result pages are `noindex, follow`: they are thin, endless variations; game pages are what search engines should index.
- Game pages set a canonical URL and Open Graph title, description and image from the game's data, so shared links show a proper preview.
- The search bar uses `next/form`: a plain GET form that works without JavaScript, upgraded to client-side navigation when JS is available.
- Images use `next/image` with `unoptimized`, because thumbnails come from many different store CDNs that would all need whitelisting for the optimizer; they are already small.
- Store logos have empty `alt=""` because the store name is written right next to them; game covers have descriptive alt text.
- Buy-or-Wait verdict is written as text inside a coloured badge, not shown by colour alone, so it works for colour-blind users and screen readers.
- Mobile-first list rows: smaller thumbnail and two-line titles under 640 px, single-line titles with bigger thumbnails above it (checked at 360 px and 1280 px).
- Root layout has a "Skip to content" link and a single `<main>` landmark for keyboard and screen-reader users; each page has exactly one `<h1>`.
- `.env.example` is excluded from the `.env*` ignore rule so the template can be committed while real secrets stay ignored.

## Authentication and database (stage 2)

- Supabase Auth with `@supabase/ssr` stores the session in cookies (not localStorage) so the server can read it during server-side rendering and protect pages before any HTML is sent.
- Supabase session cookies are not HttpOnly (the library's design, so a browser client could also read them); mitigations are short-lived access tokens (1 h), SameSite=Lax, no third-party scripts, and React's automatic output escaping against XSS.
- Session refresh runs in `proxy.ts` (Next.js 16's new name for middleware) because Server Components cannot set cookies, so the proxy is the one place that can store refreshed tokens before the page renders.
- Protected routes are checked twice: `proxy.ts` gives a fast redirect, and `requireUser()` in each page and action verifies the user with the Auth server, because Next.js documents that a proxy alone must not be the only authorization check.
- `getUser()` (asks the Auth server, notices revoked sessions) protects pages and actions; `getClaims()` (verifies the JWT locally, faster) is used only for cosmetic header links.
- All auth logic sits in one Data Access Layer file (`lib/auth.ts`) so the security rule "every protected page calls requireUser" is easy to review.
- Sign-up, login and logout are Server Actions instead of browser-side Supabase calls: no auth code runs in the browser, forms work without JavaScript, and Next.js only accepts them as same-origin POST requests (CSRF protection).
- No browser Supabase client (`lib/supabase/client.ts`) yet, because nothing in the UI needs one; it will be added only when a feature does.
- Email confirmation is required, so nobody can register with someone else's address.
- The confirmation link uses `token_hash` + `verifyOtp` (custom email template) rather than the default PKCE `code` link, because it also works when the email is opened on another device; `/auth/confirm` still accepts `code` as a fallback.
- Sign-up always answers "check your email" and login always says "email or password is incorrect", so the forms cannot be used to discover which emails have accounts (user enumeration).
- Passwords: 8–72 characters, no composition rules, following NIST SP 800-63B (length matters more than symbols); 72 is the bcrypt limit used by Supabase.
- `?next=` after login only accepts same-site paths (`safeNextPath`), preventing open-redirect phishing links.
- Logout is a POST form (Server Action) with `scope: "local"`: a GET link could be triggered by another site, and "local" logs out only this device.
- Auth pages and account pages are `noindex`; they have no value in search results.
- Database security uses two layers: explicit GRANTs (which operations a role may attempt, including column-level grants) and RLS policies (which rows), because Supabase grants all privileges to API roles on new tables by default.
- RLS policies use `(select auth.uid())` rather than `auth.uid()`, so Postgres evaluates it once per query instead of once per row (Supabase performance guidance).
- `profiles` rows are created by a `security definer` trigger on `auth.users` with an empty `search_path`, so clients need no insert rights and cannot create fake profiles.
- `wishlist_items.user_id` defaults to `auth.uid()` and the policies use `with check`, so a row can never be written for another user even if the app sent a wrong id.
- Data rules are duplicated as CHECK constraints (game id format, title length, price ≥ 0), so the database stays valid even if a bug bypasses zod.
- `price_snapshots` is readable by everyone but writable only by the server's secret key (service role), so nobody holding the public key can insert fake prices.
- Price history keeps one real observation per game per UTC day (unique constraint + `on conflict do nothing`), which bounds table growth and is enough resolution for a price chart.
- Snapshots are written with Next.js `after()`, so recording never slows down the game page and a database error never breaks it.
- No historical prices are generated or backfilled: CheapShark has no history endpoint, and invented data would make the chart and the report dishonest.
- Without Supabase environment variables the site still runs: price pages work and auth pages say "not configured", so a fresh clone or a missing variable does not take the whole site down.
- Auth helpers call `connection()` first so that user-specific pages are always rendered per request, regardless of which environment variables existed at build time.
- RLS was tested with a SQL script (`supabase/tests/rls_check.sql`) that impersonates two users and an anonymous visitor inside a rolled-back transaction, so the same test can be re-run in the Supabase SQL Editor and nothing is left behind.
- The RLS test was itself checked by deliberately weakening a policy and confirming the script fails (a test that cannot fail proves nothing).

## Wishlist (stage 2)

- Wishlist changes are Server Actions that call `requireUser()` and validate with zod themselves; they never trust that the page or the proxy already checked.
- Wishlist writes use the user's own session, not the secret key, so Row Level Security protects them; a bug in our code cannot touch another user's rows.
- The game title and cover saved in the wishlist are looked up from CheapShark on the server by id, not taken from hidden form fields that a user could edit.
- The forms work through `useActionState` and return a `{ ok, message }` object instead of throwing, so expected problems ("limit reached", "invalid price") show next to the field.
- After a change the action calls `refresh()` (re-render the current page) and `revalidatePath('/wishlist')` (drop a prefetched copy), instead of client-side state, so the server stays the single source of truth.
- Adding a game that is already on the list is treated as success (unique-violation 23505 is ignored), which makes double clicks harmless.
- "Target reached" means best price ≤ target, compared in whole cents like the Buy-or-Wait rule, so 0.1 + 0.2 style rounding cannot flip it.
- The target price accepts "9.99" and "9,99" (European keyboards), at most 2 decimals, below 1,000,000 (the column is numeric(8,2)); empty clears the target.
- A wishlist holds at most 50 games, enforced by a database trigger (clients can bypass the app) and mirrored in the UI; 50 keeps the page at two CheapShark requests.
- Wishlist prices come from CheapShark's multi-id lookup (`/games?ids=`, 25 ids per request, cached 10 min) instead of one request per game, to respect the rate limit.
- If CheapShark is down, the wishlist still lists the games and only the prices say "unavailable": the user's own data should not depend on a third-party service.
- Unit tests use Node's built-in test runner (`node --test`, which runs TypeScript directly) instead of adding Jest or Vitest, so there is no extra dependency to explain.
- The integration test creates confirmed users through the Admin API and deletes them afterwards, so it can run repeatedly without sending emails or leaving data behind.
- Known limitation, accepted: logout ends the session on the Auth server, but an already-issued access token stays valid until it expires (≤ 1 hour). Protected pages call `getUser()`, so they refuse it; only the cosmetic header (local `getClaims()`) and the Data API (still limited by RLS to that user's rows) accept it. Shorter token lifetime (Auth settings) is the trade-off lever.

## Visual design (stage 2, "departure board")

- The look is based on airport departure boards: games are "departures", Buy or Wait is the "status" column. A real-world metaphor gives every styling choice a reason, instead of template defaults.
- Deal Rating is shown as RPG loot rarity (common, rare, epic, legendary); "epic" starts at 8, the same threshold as the GOOD DEAL verdict, so the two never disagree. The word and number are always written, never colour alone (WCAG 1.4.1).
- The game page shows a till-style "receipt" for the best offer (normal price, discount, you pay, you save, distance to the all-time low), computed in whole cents.
- All colours, text sizes and fonts are named tokens in `app/globals.css` (`@theme`); components use only these names, so the design can be changed in one place.
- Spacing follows an 8px grid (4px for small details), as in Material Design and Müller-Brockmann's *Grid Systems in Graphic Design*; Tailwind's 4px scale makes this a rule of "even steps only".
- Text sizes follow a modular scale with ratio 1.25 (13/16/20/25/31 px), after Bringhurst's *The Elements of Typographic Style* and Tim Brown's "More Meaningful Typography"; body text is 16px with line height 1.5 (WCAG 1.4.12).
- Paragraphs are limited to about 65 characters per line (`max-w-prose`), within Bringhurst's 45–75 range.
- Every text colour has at least 4.5:1 contrast on every background (WCAG 2.2 AA), checked with a script; input borders have at least 3:1 (WCAG 1.4.11).
- Buttons, links in the header and list rows are at least 48px tall (Material 48dp, Apple HIG 44pt, WCAG 2.5.8).
- Prices use monospace tabular numerals so digits line up in columns, like a board or a receipt.
- Fonts: IBM Plex Sans and IBM Plex Mono (open licence, designed as a pair for interfaces), loaded with `next/font` so they are served from our domain with no layout shift.
- One dark theme only: the board look depends on it, and one well-tested theme is better than two half-tested ones.
- Square corners and thin lines instead of rounded cards and shadows: this was the most visible "template" signature of the old design.
- One focus style for the whole site (2px yellow outline) in the base CSS, instead of repeating focus classes on every element (WCAG 2.4.7).
- Home page carousel of the top 3 deals, chosen by the student despite usability research against carousels (Nielsen Norman Group), and made safe: no auto-rotation (WCAG 2.2.2), arrows, dots and arrow keys (W3C ARIA carousel pattern), and every slide's game is also in the board below.
- The carousel slides with CSS scroll-snap (swipe works without JavaScript); a small Client Component only adds buttons, dots, keys and the counter. No carousel library.
- Large artwork comes from Steam's "library hero" image, built from the Steam app id. A HEAD request (cached for a day) checks it exists; games without it are skipped in the carousel and get the small cover on the game page.
- Only Steam's image path is allowed through the Next.js image optimizer (`images.remotePatterns`), so 3840px artwork is resized per screen; small covers from many store CDNs stay `unoptimized`.
- The first carousel image and the game-page banner load eagerly with high fetch priority (they are the largest visible element); other slides load lazily. Next.js 16 deprecated `priority` for this.
- The carousel's verdicts are computed from real data (each game's all-time low), so the home page never shows an invented status; the board shows the discount instead, because the deals list has no all-time low.
- Game artwork belongs to its publishers; it is used to identify the game, like store and deal sites do, and the footer says so.
- Price-history recording moved into its own component that waits for a real request (`connection()`), because Next.js would otherwise run it while prerendering the page, which is not a real observation.

## Test isolation (audit task M9)

- Write-capable tests run only against a separate, disposable Supabase project named in `.env.integration`, never the `.env.local` project: a test that creates users and rows must not be able to damage or pollute real data.
- The target is approved by pure code with no network (`tests/integration/target.mjs`), so the refusal can be unit-tested offline and happens before any request.
- Approval needs the project ref typed twice (URL and `IT_DISPOSABLE_CONFIRM`), so pointing the test at a project is always a deliberate act, not a copy-paste accident.
- The runner reads only the two public values from `.env.local`, just to recognise and refuse the live project; it never loads the live secret key.
- A read-only preflight refuses a project that holds accounts not created by the test: the strongest sign that a project is not disposable.
- The runner starts its own app with `NODE_ENV=test`, because in test mode Next.js does not load `.env.local`; all settings are passed explicitly. The old `APP_URL` option (test whatever app is running) was removed: its backend could not be verified.
- CheapShark is replaced in tests by a local fixture server with fixed prices, so expected results are known in advance and the test sends no traffic to CheapShark. The app accepts `CHEAPSHARK_API_BASE` only as a 127.0.0.1 address and stops on any other value.
- Fixture game ids are unique to each run, so a leftover row or a cached response from an earlier run cannot make a run pass.
- Background writes (`after()`) are checked with bounded polling (at most 15 s), not a fixed sleep: fast when it works, a clear failure when it does not.
- Cleanup is proven by counting leftovers after deleting, including the shared `price_snapshots` rows; leftovers fail the run and are named by id, never with keys.
- The SQL test refuses to run unless the project carries a `gamedeal_disposable` schema marker, which only the test project gets.
- The test project gets a few extra rights for the secret key (read profiles/wishlist, delete own snapshots) from `supabase/tests/disposable_setup.sql`, not from the migrations: newer Supabase projects grant `service_role` nothing by default, the app needs only `insert` on `price_snapshots`, and test-only rights must not reach the live schema.
- Text checks on pages count only visible HTML (outside `<script>`), because React embeds a second copy of the page data in script tags.

## Unknown is not zero (audit task H1)

- CheapShark values are checked before they become numbers (`lib/cheapsharkParse.ts`): a price must be a plain decimal with at most 2 decimals and at most 999999.99 (the database's numeric(8,2)); `z.coerce.number()` was dropped because it turns null, "" and false into 0.
- An offer without a valid price is left out and counted, and the page says how many: showing a made-up price is worse than showing fewer offers.
- Each record is checked on its own (`safeParse` per row), so one malformed record never discards the other games or deals.
- The all-time low, the normal price and the Deal Rating are optional and independent: when missing they are `null`, and the parts that need them (BUY, "above all-time low", discount, rarity) are simply not shown.
- Without a known all-time low the verdict can be GOOD DEAL (rating) or WAIT, never BUY, and its reason never claims a comparison with the low.
- Ratings are matched to offers by deal id, not store id (two editions at one store have different deals), and the verdict uses the best rating among the current offers only, so a rating of an expired deal cannot change it. Checked against the real API: all 4 deal ids of LEGO Batman match between /games and /deals.
- The discount percent is computed from the two prices shown instead of trusting CheapShark's separate "savings" field, so the numbers on screen always agree.
- The snapshot writer re-checks price, store id and game id itself (second line of defence), so only real observations reach price history.
- Types are `number | null` instead of `number`, so TypeScript lists every place that assumed a price is always known.
- Large monospace type is used only for real prices; "Price unavailable" and "Unknown" are written in normal text, so a big number always means a known price (and the words fit at 360 px).

## Snapshots dated by observation (audit task H2)

- A snapshot's `captured_at` is the moment CheapShark reported the price, stamped inside the cached fetch function, not the moment of the database write: the write runs after the response and the data may come from the cache, so write time can be minutes later and even on the next UTC day.
- The timestamp is created inside the `'use cache'` function, so Next.js stores it with the result (documented behaviour): a cache hit returns the original time and a failed refresh, which throws, never creates a newer one.
- No database change: `captured_on` is already generated from `captured_at`, so sending the right `captured_at` puts each observation on the right day, and the existing unique (game, day) rule plus "do nothing on conflict" keeps the first writer unchanged.
- Writes accept observations at most 15 minutes old (cache freshness 10 minutes plus slack) and at most 1 minute in the future (clock skew); this limit is defined in `lib/snapshotPolicy.ts`, separately from the cache settings, because the two answer different questions (how fresh a page may be vs. how old a stored observation may be).
- The page shows "Prices checked <time> UTC" from the same timestamp, so visitors can see how fresh the prices are and the test can compare the page with the stored row.
- Old rows (written before this change) are documented, not rewritten or deleted: inventing better timestamps for them would be fabricating history.

## Keep good results when one lookup fails (audit task M5)

- A game lookup has three outcomes, not two: found, missing (CheapShark says the id does not exist → 404) and unavailable (timeout, 429, 5xx, unreadable answer). "Unavailable" must never be shown as "not found", because we do not know that.
- The "prices could not be loaded" state for a game is rendered by the page itself (with a plain "Try again" link), not by throwing to error.tsx. It then works without JavaScript, gets an honest page title, and can be tested over HTTP. error.tsx stays for unexpected errors.
- Wishlist price batches use `Promise.allSettled`: each batch of 25 succeeds or fails on its own, so one failed request only costs its own prices. Ids of failed batches are reported separately (`failedIds`) so the page can say how many prices are missing.
- Store names are decoration: if the store list fails, offers are still shown, named "Store #<id>". Deal ratings and Steam artwork were already optional.
- Only a confirmed empty offer list says "Not on sale"; a failed batch, an unknown id or a malformed record all say "Price unavailable".
- "Add to wishlist" tells a provider failure ("try again in a minute") apart from an unknown game ("could not be found").

## Strict BUY threshold (audit task L3)

- BUY uses the spec's rule exactly, `price ≤ low × 1.10`, checked as `price in cents × 100 ≤ low in cents × 110`. Both sides are whole numbers, so the limit is never rounded: for a $2.28 low the limit is $2.508, and $2.51 is not BUY. The old code rounded the limit to the nearest cent first ($2.51), which let prices up to half a cent above the written rule count as BUY.

## Narrow effective database rights (audit task L2)

- Changes to the database go in a new forward migration (`20261220130000_narrow_privileges.sql`); the three original migration files stay as they were applied.
- Logged-in users may insert only `game_id, title, thumb, target_price` (column-level `GRANT INSERT`), so `id`, `user_id` and `created_at` always come from the database. RLS alone only stopped `user_id` from naming someone else; it could not stop a client choosing its own id or backdating `created_at`.
- Wishlist title and cover are treated as untrusted client data, because the Data API lets users skip our server: the database limits their size (cover ≤ 500 characters, like the existing 200 for titles), they are shown only to their owner, and they never feed the shared price history.
- The secret key's role (`service_role`) gets explicit `revoke all` plus `select, insert` on `price_snapshots` only, instead of relying on project defaults. Older Supabase projects gave it every right on every table; the app only adds snapshots, so a leaked key should not be able to read or wipe wishlists through the Data API.
- Effective rights are measured, not assumed: a read-only catalog report (`supabase/tests/privileges_report.sql`) and an integration check that probes every role × table × operation with requests that cannot change data (filters that match no row, or rows that break a CHECK, because Postgres checks the privilege first).
- Default privileges for future tables are recorded but not changed: altering them affects every later table and the dashboard's behaviour, while explicit `revoke all` per table already gives the same protection.

## Reproducible setup and submission (audit task H3)

- The README replaces the create-next-app starter text with the real setup: prerequisites, `npm ci` (locked versions), environment variables by name only, migration order, Supabase origin and email-template settings, safe test commands and demo limitations.
- `npm ci` instead of `npm install` in all instructions, because it installs exactly what `package-lock.json` records and fails instead of silently changing versions.
- `package.json` declares `"engines": { "node": ">=20.9.0" }` (the minimum for Next.js 16) and a `typecheck` script (`next typegen && tsc --noEmit`), because `tsc` alone fails on a fresh clone until Next.js has generated its route types.
- The submitted version is marked with a git tag, because a tag names one exact commit forever, while a branch moves.
- Machine-specific files (`.claude/launch.json`, `.claude/settings.local.json`, `.vscode/`) are git-ignored; the shared `.claude/settings.json` (it blocks AI tools from committing or pushing) stays tracked.
- Every handover lists new untracked files, because a commit with only the changed files compiled nowhere but here: it lacked `lib/snapshotPolicy.ts` and lost 6 unit tests without any test failing.

## Wishlist limit: safe retries and owner-only counting (audit task M7)

- The 50-game limit stays in the database trigger with its per-user advisory lock: tests with parallel requests (10 rounds, plus 5 with a rolled-back request) found no way past it, so the serialization was not changed.
- A game that is already on the list is checked before the count, so a retry (double click, second tab, network retry) on a full list is answered "already there" by the unique constraint instead of "list full". The app shows "Already on your wishlist." and treats it as success; the existing row and its target are untouched.
- The trigger is `security definer` and can count any list, so it first checks that the row is for the caller's own list and otherwise refuses with the same error code as RLS. Without that, "full" versus "not allowed" would reveal whether another user's list is full. Since L2 the column grant already stops this; the trigger check is defence in depth.
- The design relies on READ COMMITTED (the default): after waiting for the lock, the count sees the other transaction's committed row. The read-only privilege report now lists the isolation setting and any override, so a change would be visible.
- Changes go in a new migration with `create or replace function`, which keeps the function's existing (revoked) grants and leaves the trigger and the earlier migration files unchanged.

## Wishlist feedback that follows the last action (audit task M6)

- Each Server Action result carries the time the server produced it, and a control with two forms shows the newest one. Choosing the message by which button is visible guessed wrong after a flip; a timestamp needs no extra state and still works when the page is re-rendered by the server.
- Success is announced as well as failure ("Added to your wishlist."), because a screen-reader user otherwise hears nothing when a press works.
- Message areas are always rendered with `role="status"`: a live region that appears together with its first message is often not announced.
- Busy buttons use `aria-disabled` plus an `onSubmit` guard instead of `disabled`: a browser moves keyboard focus away from a button the moment it becomes disabled.
- The Add/Remove button stays the first element in its form in both states (the "On your wishlist" label is moved visually with CSS `order-first`), so React keeps the same DOM node and focus survives the flip.

## Session cookies through redirects, honest logout (audit task L1)

- The proxy collects every cookie change and copies it onto the response it finally returns, including the login redirect. A redirect is a new response object; without the copy it silently dropped the deletion of a dead session.
- Every response that changes a session cookie gets `Cache-Control: private, no-store` from our code, because Supabase adds it only when it writes a session, not when it deletes one.
- Log out is treated as two outcomes: local (delete this browser's cookies, always done) and remote (Supabase revokes the refresh token, can fail). On a remote failure the user is told the truth on the login page instead of a silent success.
- Only the expected cookie error in Server Components ("Cookies can only be modified…") is ignored; other cookie-write failures are logged by error type only (never cookie values) and fail the request.
- Failure cases are tested with a small local forwarding proxy in front of the disposable Supabase project, instead of mocking Supabase inside the app: the app code under test is unchanged and the real Supabase answers every other call.

## Authoritative session checks and safe return paths (audit task M1)

- Auth checks have three answers, not two: logged in, logged out, and "Supabase did not answer". Treating an outage as "logged out" sent users to /login, which saw the cookie and sent them back: a redirect loop, and a reason to destroy a session that was fine.
- Outage vs. rejection is decided by supabase-js's error class and HTTP status (network error, 5xx, 429 = outage; 400/401/403 = rejected) in one small pure function, so the rule is unit-tested and the same in the proxy and the pages.
- Login and sign-up use the authoritative `getUser()` before sending a visitor away. It costs one request to Supabase on those two pages, but a revoked session can no longer hide the forms. The header keeps the cheap local check, because it only chooses links and grants nothing.
- `requireUser()` redirects only logged-out visitors; for "unavailable" every caller writes its own short branch (message on pages, `{ ok: false }` in actions). That is a few repeated lines, but each protected page and action visibly makes its own decision, which is the rule being defended.
- Return destinations are an allow-list of the three pages a login can lead back to (/account, /wishlist, /game/<valid id>), instead of "any same-site path". A short list is easier to prove safe than a pattern, and it also excludes the login form itself and callback routes.

## SEO: sitemap, robots, structured data, metadata in `<head>`

- `sitemap.xml` lists the home page and the game pages of today's top deals, from the same cached `getTopDeals(20)` call as the home page, so it costs no extra CheapShark request; it is cached for 10 minutes like the deals. No `lastModified`, because an invented date would mislead crawlers.
- `robots.txt` blocks /account, /wishlist, /login, /signup, /search and /auth/ (personal or `noindex` pages). Both files use the existing `SITE_URL` variable instead of a new `NEXT_PUBLIC_SITE_URL`: it is read only on the server, and one variable cannot drift apart from the canonical links.
- Game pages carry JSON-LD (schema.org `Product` + `AggregateOffer`: lowest and highest price in USD, number of offers) built from the same validated offers as the page; no `offers` when there is no valid price, so search engines never see a made-up $0. `<` is escaped so a game title cannot close the `<script>` tag.
- ~~`htmlLimitedBots: /.*/` makes Next.js put metadata in the initial `<head>` for every visitor instead of streaming it into `<body>`.~~ **Reverted (bug fix after `candidate-3`):** on Vercel this override was followed by React hydration error #418 on every load of `/` and `/login` (TESTING §3.0.13). With Cache Components, a request matched by `htmlLimitedBots` skips the prerendered shell, while Vercel serves those pages from its cached prerender. `htmlLimitedBots` is back at the Next.js default: static metadata (home, login, …) is in `<head>` anyway; game pages stream it for browsers and Googlebot (which runs JavaScript) and put it in `<head>` for the simple bots on Next's list (e.g. Bingbot, facebookexternalhit). Cost: Lighthouse's "meta-description" audit on game pages fails again (SEO 91, as in TESTING §3.0.11), a lab check, not a search-engine result. A working site comes before a lab score.

## Security headers

- One Content-Security-Policy plus X-Frame-Options DENY, nosniff, strict-origin-when-cross-origin referrers and a Permissions-Policy, set for every route in `next.config.ts`.
- No nonces: the Next.js CSP guide says nonces require rendering every page per request and do not work with Partial Prerendering, which this app uses (Cache Components). The price is `script-src 'unsafe-inline'`; XSS is still limited by React's escaping, zod validation and no `dangerouslySetInnerHTML` except the escaped JSON-LD. `'unsafe-eval'` only in development.
- `img-src https:` instead of a list of hosts: cover and logo URLs come from CheapShark and point to many stores' image servers (seen: Steam, Fanatical, GamersGate, Green Man Gaming, CheapShark), so a fixed list would hide covers. Images cannot run scripts.
- `connect-src 'self'`: the browser never talks to Supabase or CheapShark directly; both are called only on the server.

## Rate limiting

- A fixed-window counter per IP address (10 log-in/sign-up attempts and 30 wishlist changes per minute), checked at the start of each Server Action. Fixed window was chosen because it is the simplest correct limiter to explain and test.
- In memory, per server instance: on Vercel each running instance has its own counters and they reset on a cold start, so the effective limit is higher than configured. It is a speed bump against scripts, not a guarantee; a shared store (e.g. Redis) would be needed for a hard limit. Supabase's own auth rate limits still apply behind it.
- There is no API route that calls CheapShark (search and game pages are server-rendered and cached), so there is no endpoint to limit there.

## Session cookie flags

- Session cookies are `HttpOnly` and `SameSite=Lax` everywhere, and `Secure` when `SITE_URL` is https. The `@supabase/ssr` default is not HttpOnly so that a browser Supabase client can read it; this app has none, so scripts on the page do not need (and now cannot get) the session.
