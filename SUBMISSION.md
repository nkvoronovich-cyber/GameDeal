# Submission notes

Status on 2026-12-20. Every statement here points to recorded evidence in TESTING.md, DATABASE.md or REQUIREMENTS_MATRIX.md; nothing is claimed that was not run.

## 1. Submitted revision

- **Code:** tag `candidate-2` = commit `de7af7b` on `main` (GitHub: `nkvoronovich-cyber/GameDeal`), **plus the SEO and security change of 2026-12-20** (TESTING §3.0.12). Until that change is committed and tagged, the submitted code is `candidate-2` and the SEO/security rows below describe the working tree.
- **Other later commits on `main`** change documentation only.
- `candidate-2` was verified from a fresh GitHub clone: `npm ci`, lint, typecheck, 128 unit tests, build (11/11 pages), `npm start`, offline app checks 15/15 (TESTING §3.0.6). Supabase features: integration test 44/44, run twice against a disposable project (TESTING §3.0.7–3.0.10).
- **Database:** all five migrations are applied to the live Supabase project; rights checked before and after the last two (DATABASE.md).
- **Not deployed.** The app runs locally (`npm ci`, `.env.local`, `npm run dev` or `npm run build && npm start`, README §2–5).

## 2. Checklist

| Item | State |
|---|---|
| Fresh clone builds and runs with the README steps | Done (TESTING §3.0.6) |
| Lint, typecheck, unit tests, build pass | Done (136/136 unit tests after the SEO/security change) |
| Supabase behaviour tested against a disposable project | Done (44/44, twice for candidate-2 and twice after the SEO/security change) |
| Live database migrated (L2, M7) and checked | Done (DATABASE.md, before/after table) |
| No secrets in tracked files or git history | Done (TESTING §3.0.11) |
| `.env.example` lists every variable by name, no values | Done |
| Layouts at 360 / 768 / 1280 px, keyboard focus, Lighthouse | Done for public and auth pages (TESTING §3.0.11) |
| Requirements mapped to evidence | Done (REQUIREMENTS_MATRIX.md) |
| Public deployment | Not done (not part of this submission) |

## 3. Known limitations

| Area | Limitation |
|---|---|
| Deployment | Not deployed to Vercel; no public URL. |
| Search | CheapShark's search does not understand abbreviations: "gta 5" finds unrelated titles; the full name works (K1). |
| Forms | After a failed log-in or sign-up the email field is emptied (K2). |
| No JavaScript | The "game not found" page is nearly empty without JavaScript (K3); the add-to-wishlist form was tested without JavaScript (it works); other pages render on the server. |
| SEO | Not submitted to a real search engine (no deployment); sitemap and canonical links use `SITE_URL`, which must be the public address when deployed. |
| Security | The CSP allows inline scripts (`'unsafe-inline'`), because nonces would turn off Partial Prerendering. Rate limits are kept in memory per server instance, so on a serverless host they are a speed bump, not a hard limit. The `Secure` cookie flag applies only on an https site. |
| Header | The header's "Account" link uses a fast local token check (it grants nothing); with a revoked session it may show until the user clicks. |
| Not run | Confirmation-email link by hand; real screen reader; Safari and Firefox; logged-in pages at 360 and 768 px; Lighthouse on a deployed site. |
| Extensions | Filters, Steam/Metacritic ratings, URL filter state and the price-history chart are not implemented; price observations are collected. |

## 4. Implementation and testing summary (for the report)

**Implementation.** GameDeal is a Next.js 16 App Router application in TypeScript with Tailwind CSS. Game prices come from the CheapShark API, called only on the server (`lib/cheapshark.ts`) and cached for ten minutes; a failed lookup is shown as "unavailable" and never as a price of zero. Accounts, wishlists and price history are stored in Supabase Postgres. Every table has Row Level Security; logged-in users may insert only four wishlist columns, so the database itself assigns ids, owners and times, and the server key may only read and add price snapshots. A database trigger limits a wishlist to 50 games, using a per-user lock so parallel requests cannot exceed it; a repeated add is reported as "already on your wishlist". Sessions use cookies (`@supabase/ssr`); every protected page and each wishlist action checks the user with the Auth server, and an unreachable Auth server produces a "try again" message instead of a redirect loop. After log-in, users can only be sent back to the account, wishlist or a game page. Input is validated with zod. Every response carries security headers (Content-Security-Policy, framing denied, nosniff, referrer and permissions policies); session cookies are HttpOnly and SameSite=Lax; log-in, sign-up and wishlist changes are rate limited per IP address. For search engines there is a sitemap, robots.txt, metadata in the initial `<head>` and JSON-LD price data on game pages. The game page compares store offers and gives a Buy or Wait verdict (Buy when the price is within 10 % of the all-time low, computed in whole cents).

**Testing.** 136 unit tests (validation, deal rules, snapshot timing, action feedback, auth error classification, structured data, rate limiter). An offline application test (15 checks) runs the app against a local fixture server for CheapShark, including provider failures. An integration test (44 checks) runs the app against a separate, disposable Supabase project with throwaway users and verifies cleanup; it covers authentication, data isolation between users, database rights, the wishlist limit under parallel requests, session refresh, logout when Supabase fails, revoked sessions and an Auth outage. The outage and logout cases are simulated with a small local proxy in front of the disposable project. A SQL check script tests Row Level Security and grants on a local Postgres engine. Each fix was first shown to fail on the old code and then to pass, with the same tests. Final checks: layouts at 360, 768 and 1280 px, keyboard focus, and Lighthouse on the production build (accessibility 100 on the pages tested).
