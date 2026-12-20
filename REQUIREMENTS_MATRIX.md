# Requirements matrix

Maps each assignment requirement (PROJECT_SPEC.md §2) and MVP item (§3) to the code that implements it and the evidence for it. Reviewed against the recorded evidence on 2026-12-20 (submission code = tag `candidate-3`, commit `5a59447`: `candidate-2` plus the SEO and security change, TESTING §3.0.12).

Status words (used only in this sense):
- **Verified**: implemented, and a check was actually run with a recorded result (TESTING.md section given).
- **Partially verified**: implemented; some parts were checked, others not (listed).
- **Implemented, not run**: the code exists, but no check of it was run and recorded.
- **Not implemented**: no code.

"Automated, disposable project" means `npm run test:integration` against a separate Supabase project with throwaway users, 44/44 passed twice on 2026-12-20 (TESTING §3.0.7–3.0.10).

## Assignment requirements (§2)

| Requirement | Implementation | Files | Status | Evidence |
|---|---|---|---|---|
| Back-end + front-end | Next.js App Router: Server Components, Server Actions and a Route Handler on the back end; React UI on the front end | `app/`, `lib/`, `components/` | Verified | Fresh GitHub clone of `candidate-2`: `npm ci`, lint, typecheck, 128 unit tests, build 11/11, `npm start` (TESTING §3.0.6) |
| User session management | Supabase Auth (email + password + confirmation). Session cookies via `@supabase/ssr`; `proxy.ts` refreshes tokens and keeps cookie changes on redirects; pages and actions check the user with the Auth server; "service unavailable" handled separately from "logged out" | `proxy.ts`, `lib/supabase/*`, `lib/auth.ts`, `app/auth/*`, `app/login`, `app/signup`, `app/account`, `app/wishlist` | Partially verified | Automated, disposable project: log-in, wrong password, unconfirmed user, session cookie, token refresh, logout (also when Supabase fails), revoked session, outage, return paths (A1–A3, S1, S3, L1, L1a–d, M1a–c). **Not run:** the confirmation-email link (needs a real inbox; TESTING 3.2 A1/A4/A5) |
| External API via back-end | CheapShark only from `lib/cheapshark.ts` (`server-only`), cached 10 min (`use cache` + `cacheLife`), timeouts and partial failures handled | `lib/cheapshark.ts` | Verified | Offline app test O6: every CheapShark request was made by the server and answered by the fixture server; O13–O15 provider failures (TESTING §3.0.3) |
| Responsive design | Mobile-first Tailwind | `components/`, `app/` | Partially verified | Public and auth pages at 360, 768 and 1280 px: no horizontal scroll, one `<h1>` (TESTING §3.0.11). **Not run:** logged-in pages (/account, /wishlist) at 360 and 768 px |
| SEO | SSR, `generateMetadata` on every page (in the initial `<head>` for static pages and simple bots; streamed on game pages for browsers and Googlebot), canonical + Open Graph on game pages, `noindex` on search/auth/account pages, `sitemap.xml`, `robots.txt`, JSON-LD (Product + AggregateOffer) on game pages, semantic HTML, one `<h1>` per page | `app/**/page.tsx`, `app/sitemap.ts`, `app/robots.ts`, `lib/structuredData.ts`, `next.config.ts` | Verified | Lighthouse SEO: home 100, game page 91 measured without the `htmlLimitedBots` override (§3.0.11; "meta-description", streamed metadata), 100 with it (§3.0.12); the override was removed as a bug fix (§3.0.14), so 91 applies again (not re-run), login 60 (by design: `noindex`) (TESTING §3.0.11, §3.0.12); metadata position, sitemap, robots and JSON-LD checked with `curl`; JSON-LD unit tests. On the deployed site sitemap, robots.txt and canonical use the public address (TESTING §3.0.13). Not submitted to a search engine |
| Database communication | Supabase Postgres: `profiles`, `wishlist_items`, `price_snapshots`; RLS on every table; column-level grants; wishlist limit trigger | `supabase/migrations/`, `app/wishlist`, `lib/priceHistory.ts` | Verified | `rls_check.sql` on a local Postgres engine (PGlite, 4 privilege setups); automated, disposable project (I1–I5, D3–D7, W1–W3, H1–H5, L2a–b, M7a–e); live project rights check before/after the L2 and M7 migrations (DATABASE.md) |
| UI/UX best practices | Loading skeletons, empty and error states, labelled forms with linked error messages, skip link, visible focus, live result messages | `components/`, `app/**/loading.tsx`, `app/**/error.tsx` | Partially verified | Lighthouse accessibility 100 on home, game and login (mobile and desktop); keyboard order and visible focus on home; form errors linked with `aria-describedby`; wishlist feedback and focus (TESTING §3.0.8, §3.0.11). **Not run:** real screen reader, usability test with users |
| Web security | zod on all input; RLS + column grants; secrets only in env; return-path allow-list; Server Actions (POST + Origin check); `private, no-store` on cookie-setting responses; no user enumeration in auth messages | `lib/validation.ts`, `supabase/migrations/`, `app/auth/actions.ts`, `lib/supabase/proxy.ts` | Partially verified | Unit tests (validation, return paths); automated, disposable project (I1–I3, D4–D6, L2a–b, M7e, L1a, L1d, M1a–c); no secret values in tracked files or history (TESTING §3.0.11). Security headers (CSP without nonces, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy) checked in responses and in the browser; log-in rate limit checked in the browser, limiter unit-tested; session cookies `HttpOnly` + `SameSite=Lax` checked by the integration test (TESTING §3.0.12). **Implemented, not run:** CSRF Origin check (framework behaviour, no negative test); `Secure` cookie flag (https only). **Limits:** CSP allows inline scripts (no nonces, see DECISIONS.md); rate limits are per server instance |

## MVP scope (§3)

| # | Item | Status | Evidence / notes |
|---|---|---|---|
| 1 | Home: top deals + search bar | Verified | Offline O2, O11; layouts and Lighthouse (§3.0.11) |
| 2 | Search by title | Verified | Offline O3, O10. Known limitation K1: CheapShark's search does not understand abbreviations ("gta 5") |
| 3 | Game page: offers, cheapest ever, Buy or Wait | Verified | Offline O4, O7–O9, O13–O15; unit tests for `lib/dealLogic.ts` (BUY within 10 % of the all-time low, integer cents) |
| 4 | Auth: sign up, log in, log out | Partially verified | Automated, disposable project (see session management). Confirmation-email link: not run |
| 5 | Wishlist: add/remove, target price, "target reached" | Verified | Automated, disposable project (W1–W3, I4, I5, D7, M7a–e, M1a, M1c); browser check of feedback and focus (§3.0.8); owner's smoke test on the live project after the L2/M7 migrations (2026-12-20, owner-reported) |
| 6 | SEO + responsive + security basics | Partially verified | See the table above |
| 7 | Deployed on Vercel | Partially verified | https://game-deal-brown.vercel.app, built from `5a59447`. Checked live, logged out: headers, canonical, robots.txt, sitemap, JSON-LD, protected-page redirect (TESTING §3.0.13). Not yet run there: log-in, wishlist, confirmation email, Lighthouse. Hydration error #418 in the console on `/` and `/login` (SUBMISSION §3). Steps: README §9 |

## Approved extensions (§3a)

| Extension | Status |
|---|---|
| Advanced discovery and filtering | Not implemented |
| Steam and Metacritic ratings | Not implemented (the CheapShark deal rating is shown) |
| URL-based filter state | Not implemented |
| Price history from real observations | Collection: Verified (H1–H5, one row per game per UTC day, dated by observation time). Chart: Not implemented |
| Custom visual identity | Verified: "departure board" design, top-3 carousel, savings receipt, deal rating as rarity; WCAG AA contrast (TESTING 1.6); layouts at 360/768/1280 px (§3.0.11) |
