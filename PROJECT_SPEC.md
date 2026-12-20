# GameDeal — Project Specification

Coursework for **UFCE4W-30-2 Web Development and User Experience** (TSI, 2026/2027, PROJ, 50% of module).
Deliverables: a working web application + a PDF report (max 2750 words) submitted via TSI LMS / Moodle. The student must be able to demo the app and answer the tutor's questions about it.

## 1. Idea

GameDeal is a PC game price tracker. Users search games, compare current deals across stores, see the historical lowest price, get a simple "Buy or Wait" hint, and keep a personal wishlist with target prices.

External data source: **CheapShark API** (https://apidocs.cheapshark.com) — free, no key required.

## 2. Mandatory requirements (from the assignment) → how GameDeal meets them

| Requirement | Implementation | Where to show it |
|---|---|---|
| Back-end + front-end | Next.js (App Router): React UI + server Route Handlers / Server Components | Architecture section |
| User session management | Supabase Auth (email + password), session stored in cookies via `@supabase/ssr`; `proxy.ts` (Next.js 16's new name for middleware) refreshes the session and redirects anonymous users away from `/wishlist`, `/account`; each protected page verifies the user again on the server | Login, logout, protected route redirect |
| External API **via back-end** | All CheapShark calls go through `/api/*` route handlers or server components. The browser never calls CheapShark directly. Responses cached server-side (`revalidate`) | Network tab shows only own domain |
| Responsive design | Mobile-first Tailwind CSS, tested at 360 / 768 / 1280 px | Screenshots at 3 widths |
| SEO | Server-side rendering of game pages, `generateMetadata` (title, description, Open Graph), semantic HTML, `sitemap.xml`, `robots.txt`, JSON-LD `Product`/`Offer` on game page, clean URLs `/game/[id]` | Lighthouse SEO score, page source |
| Database communication | Supabase Postgres: `profiles`, `wishlist_items`, `price_snapshots`; Row Level Security so users only see their own rows | Wishlist CRUD |
| UI/UX best practices | Consistent design system, loading/empty/error states, accessible forms (labels, focus, contrast), keyboard navigation | Lighthouse Accessibility, short usability test with 3 people |
| Web security (MO4) | Input validation (zod), RLS, secrets only in env vars, security headers (CSP, X-Frame-Options, etc.), rate limit on API routes, no SQL string building, CSRF-safe cookie settings (SameSite) | Security section of report |

## 3. MVP scope (must be done before anything else)

1. **Home** — top current deals (CheapShark `/deals`, sorted by Deal Rating), search bar.
2. **Search** — results list by title (`/games?title=`).
3. **Game page** `/game/[id]` — cover, all store offers sorted by price, store names/logos, cheapest price ever, **Buy or Wait** badge.
4. **Auth** — sign up, log in, log out.
5. **Wishlist** — add/remove game, set target price, show "target reached" if current best price ≤ target.
6. **SEO + responsive + security basics** as in table above.
7. Deployed on **Vercel** with a public URL.

### Simple custom logic (gives the project its own value)
- **Buy or Wait**: `BUY` if current best price ≤ cheapest-ever × 1.10, `GOOD DEAL` if CheapShark dealRating ≥ 8, otherwise `WAIT`. Explain the rule in the report.
- **Deal Score** (0–100): based on CheapShark `dealRating` (0–10 → ×10) — optional.

## 3a. Approved extensions (after the MVP)

Approved by the student on 2026-12-20. They are built only after the MVP items they depend on, and only with data that CheapShark or our own database really provides.

1. **Advanced game discovery and filtering**: a "Find your next game" page built on CheapShark `/deals`. It covers maximum budget (`upperPrice`), minimum Steam rating (`steamRating`), minimum Metacritic (`metacritic`), store (`storeID`) and sort order (price, savings, reviews, Metacritic, release date). Minimum discount is not an API parameter, so it is filtered on our server, and the UI must say that results come from one API page (max 60 deals).
2. **Steam and Metacritic ratings**: show three separate scores and never mix them: Steam user reviews (% positive + review count), Metacritic critic score (0–100) and CheapShark Deal Rating (0–10, value of the offer).
3. **URL-based filter state**: every filter lives in the query string (`/discover?budget=25&rating=80`), validated with zod on the server. Links are shareable, the back button works, and no client state library is needed.
4. **Price history from real observations**: the `price_snapshots` table stores prices that our server actually received from CheapShark, starting from the day the feature goes live. CheapShark has no price-history endpoint, so **no history is backfilled, estimated or generated**. A chart with few points is shown honestly as "collected since <date>".
5. **Custom visual identity**: a redesign of the UI (direction: data-focused "game price exchange" on lists + cover-driven game pages). It changes `components/` and `app/globals.css` only; logic in `lib/` stays untouched.

## 4. Out of scope (only if time remains)
Price prediction, bundle optimizer, discount calendar, owned-games library, email alerts.

### Future improvements (not approved for implementation)
- **IGDB integration** for genres, platforms and descriptions. It needs a Twitch developer account, OAuth client-credentials tokens, and game matching by Steam app id (missing for some games). Platform availability from IGDB must never be shown as a price for that platform.
- **Currency conversion** (USD → EUR/GBP). It needs an exchange-rate source and must be labelled as an approximate conversion, not a regional store price.

## 5. Tech stack and reasons (reuse in the report)
- **Next.js on Vercel** — one codebase for front and back end; server rendering helps SEO; free hosting with HTTPS.
- **Supabase** — managed Postgres + auth with cookie sessions; Row Level Security enforces data access in the database itself.
- **Tailwind CSS** — fast responsive, mobile-first styling.
- **TypeScript + zod** — type safety and input validation.

## 6. Data model

```
profiles        (id uuid PK = auth.users.id, display_name text, created_at timestamptz)
wishlist_items  (id uuid PK, user_id uuid FK → auth.users, game_id text, title text,
                 thumb text, target_price numeric(8,2) null, created_at timestamptz,
                 UNIQUE(user_id, game_id))
price_snapshots (id bigserial PK, game_id text, best_price numeric(8,2), store_id text,
                 captured_at timestamptz, captured_on date,
                 UNIQUE(game_id, captured_on))  -- one real observation per game per UTC day,
                                                -- recorded when a game page is viewed
```
RLS:
- `wishlist_items`: select/insert/update/delete only where `user_id = auth.uid()`.
- `profiles`: select/update only where `id = auth.uid()`. Rows are created by a database trigger when a user signs up, so clients get no insert/delete rights.
- `price_snapshots`: anyone may read (prices are public data). Nobody may write through the public API; only our server writes, with the secret key, after it has fetched the price from CheapShark.

Full details: `DATABASE.md`.

## 7. Report outline (max 2750 words, PDF)
1. Domain analysis and description (~300)
2. Functional and non-functional requirements (~400)
3. Architecture overview + diagram (~350)
4. Chosen techniques with arguments (the rubric rewards *why*, not just *what*): sessions, responsive design, SEO, database, API via back-end, security (~1100)
5. UI/UX and usability testing (~250)
6. Testing and results (Lighthouse, manual tests) (~200)
7. Conclusion, limitations, future work (~150)
Plus: statement on use of AI tools, if required by TSI.

## 8. Definition of done
- All rows of table 2 demonstrable on the live URL.
- Lighthouse (mobile): Performance ≥ 80, Accessibility ≥ 90, SEO ≥ 90.
- No secrets in the repo; README with setup steps.
- Student can explain every file in `app/` and `lib/`.
