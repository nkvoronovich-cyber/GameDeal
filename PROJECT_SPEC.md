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
| User session management | Supabase Auth (email + password), session stored in secure HTTP-only cookies via `@supabase/ssr`; middleware refreshes session and protects `/wishlist`, `/account` | Login, logout, protected route redirect |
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

## 4. Out of scope (only if time remains)
Price prediction, bundle optimizer, discount calendar, owned-games library, email alerts.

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
                 captured_at timestamptz)   -- optional, filled when a game page is viewed
```
RLS: `wishlist_items` and `profiles` — select/insert/update/delete only where `user_id = auth.uid()`.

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
