# Requirements matrix

Maps each assignment requirement (PROJECT_SPEC.md §2) and MVP item (§3) to the code that implements it and the evidence for it.
Status: **Done** = implemented and tested (see TESTING.md) · **Built, untested** = code exists, tests waiting for setup · **Partial** · **Not started**.

## Assignment requirements (§2)

| Requirement | Implementation | Files | Status | Evidence |
|---|---|---|---|---|
| Back-end + front-end | Next.js App Router. Server Components, Server Actions and a Route Handler on the back end; React UI on the front end | `app/`, `lib/` | Done | Build output, TESTING 1.1 |
| User session management | Supabase Auth (email + password + email confirmation). Session in cookies via `@supabase/ssr`; `proxy.ts` refreshes the token on every request; protected pages re-check the user on the server | `proxy.ts`, `lib/supabase/*`, `lib/auth.ts`, `app/auth/*`, `app/login`, `app/signup`, `app/account`, `app/wishlist` | Done, tested | TESTING 1.3 and 3.1 (21/21 PASS, 2026-12-20); email-link steps A1/A4/A5 in 3.2 are manual |
| External API via back-end | CheapShark is called only from `lib/cheapshark.ts` (`server-only`), cached 10 min with `use cache` + `cacheLife` | `lib/cheapshark.ts` | Done | No `cheapshark.com/api` requests in the browser's network tab |
| Responsive design | Mobile-first Tailwind, checked at 360 px and 1280 px | `components/`, `app/` | Partial | Price pages checked; auth pages not yet checked at 360 px; 768 px not yet checked |
| SEO | SSR, `generateMetadata` on every page, canonical + Open Graph on game pages, `noindex` on search/auth/account pages, semantic HTML, one `<h1>` per page | `app/**/page.tsx` | Partial | `sitemap.xml`, `robots.txt`, JSON-LD not started |
| Database communication | Supabase Postgres: `profiles`, `wishlist_items`, `price_snapshots`. Reads via RLS-protected queries; writes of price history via the server | `supabase/migrations/`, `app/account`, `app/wishlist`, `lib/priceHistory.ts` | Done, tested | TESTING 1.2 (PGlite), D1 on Supabase, 3.1 integration (2026-12-20) |
| UI/UX best practices | Loading skeletons, empty and error states, labelled forms with linked error messages, skip link, visible focus | `components/`, `app/**/loading.tsx`, `app/**/error.tsx` | Partial | Lighthouse and usability test not run yet |
| Web security | zod on every input; RLS + column GRANTs; secrets only in env; open-redirect protection; Server Actions (POST + Origin check, CSRF); SameSite=Lax cookies; no user enumeration in auth messages | `lib/validation.ts`, `supabase/migrations/`, `app/auth/actions.ts` | Partial | TESTING 1.2, 1.3. Security headers (CSP etc.) and API rate limiting not started |

## MVP scope (§3)

| # | Item | Status | Notes |
|---|---|---|---|
| 1 | Home: top deals + search bar | Done | |
| 2 | Search by title | Done | |
| 3 | Game page: offers, cheapest ever, Buy or Wait | Done | Rule in `lib/dealLogic.ts` |
| 4 | Auth: sign up, log in, log out | Done, tested | Integration test 21/21 PASS; sign-up email link to be checked by hand (TESTING 3.2) |
| 5 | Wishlist: add/remove, target price, "target reached" | Done, tested (data + pages); browser clicks W1–W7 manual | Add/remove on the game page, target price + remove on `/wishlist`, "Target reached" from today's best price (`lib/dealLogic.ts` `isTargetReached`, unit-tested). Server Actions in `app/wishlist/actions.ts`. Limit 50 games (database trigger). Live tests: TESTING §3 |
| 6 | SEO + responsive + security basics | Partial | See table above |
| 7 | Deployed on Vercel | Not started | |

## Approved extensions (§3a)

| Extension | Status |
|---|---|
| Advanced discovery and filtering | Not started |
| Steam and Metacritic ratings | Not started |
| URL-based filter state | Not started |
| Price history from real observations | Collection built and verified live (`price_snapshots`, `components/PriceSnapshotRecorder.tsx`); chart not started |
| Custom visual identity | Done: "departure board" design system (`app/globals.css` tokens), top-3 deals carousel, Steam artwork banners, savings receipt, Deal Rating as rarity. Checked at 360 px and 1280 px, WCAG AA contrast (TESTING 1.6) |
