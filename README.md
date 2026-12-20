# GameDeal

A PC game price tracker. It shows current deals from the [CheapShark API](https://apidocs.cheapshark.com/), a "Buy or Wait" verdict per game, user accounts with a wishlist and target prices, and a price history collected from real observations.

University coursework (TSI, module UFCE4W-30-2). Specification: [`PROJECT_SPEC.md`](PROJECT_SPEC.md).

| Document | What it contains |
|---|---|
| [`PROJECT_SPEC.md`](PROJECT_SPEC.md) | Requirements and MVP scope (source of truth) |
| [`REQUIREMENTS_MATRIX.md`](REQUIREMENTS_MATRIX.md) | Each requirement → code → evidence |
| [`DATABASE.md`](DATABASE.md) | Tables, security model, effective rights, data collection |
| [`DECISIONS.md`](DECISIONS.md) | Design decisions and why |
| [`TESTING.md`](TESTING.md) | Every test that was run, with date and result |
| [`AGENTS.md`](AGENTS.md) | Rules for AI coding tools used in this project |

## 1. Prerequisites

- **Node.js 20.9 or newer** (Next.js 16 needs it; tested with Node 24.16 and npm 11.13). Check with `node -v`.
- **Internet access**, also during the build: the fonts are downloaded from Google Fonts at build time, and the app reads live prices from CheapShark.
- **A Supabase project** (free tier is enough) for accounts, wishlists and price history. Without one the price pages still work; see section 6.
- Git, and a terminal (PowerShell, bash or similar).

## 2. Install (locked versions)

```bash
git clone <repository-url> gamedeal
cd gamedeal
npm ci
```

`npm ci` installs exactly the versions in `package-lock.json`. Do not use `npm install` for a reproducible setup: it may update the lockfile.

## 3. Configure

### 3.1 Environment variables

Copy the template and fill it in:

```bash
cp .env.example .env.local
```

| Variable | Needed for | Where to find it |
|---|---|---|
| `SITE_URL` | canonical links, Open Graph, email links | `http://localhost:3000` locally, the public URL when deployed |
| `CHEAPSHARK_USER_AGENT` | CheapShark refuses clients without a descriptive User-Agent | keep the default or add a contact |
| `NEXT_PUBLIC_SUPABASE_URL` | accounts and wishlist | Supabase → Project Settings → API Keys (Project URL) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | accounts and wishlist | same page, key starting `sb_publishable_` |
| `SUPABASE_SECRET_KEY` | price history writes (server only) | same page, key starting `sb_secret_`. **Never** prefix it with `NEXT_PUBLIC_`; leave empty to switch price history off |

`.env.local` is ignored by git. Never commit it, and never paste key values into chats, issues or the report.

### 3.2 Supabase (once per project)

Step-by-step dashboard clicks are in [`TESTING.md` §2](TESTING.md). In short:

1. **Tables:** SQL Editor → run the files in `supabase/migrations/` **in file-name order**:
   1. `20261220120000_create_profiles.sql`
   2. `20261220120100_create_wishlist_items.sql`
   3. `20261220120200_create_price_snapshots.sql`
   4. `20261220130000_narrow_privileges.sql`
   5. `20261220140000_wishlist_limit_retry_safe.sql`
2. **Email sign-in:** Authentication → Sign In / Providers → Email: provider ON, **Confirm email ON**, minimum password length 8.
3. **Origins (URL configuration):** Authentication → URL Configuration:
   - Site URL = the same value as `SITE_URL` (`http://localhost:3000` locally);
   - Redirect URLs: add `http://localhost:3000/**` (and later `https://<your-app>.vercel.app/**`).
4. **Confirmation email template:** Authentication → Emails → Templates → Confirm signup → paste [`supabase/templates/confirm-signup.html`](supabase/templates/confirm-signup.html). Its link goes to `/auth/confirm?token_hash=…`, which the app checks on the server; the default Supabase template does not work with this app.
5. **Check (optional, read-only):** run `supabase/tests/privileges_report.sql` and compare with "Effective rights" in [`DATABASE.md`](DATABASE.md).

## 4. Run

```bash
npm run dev          # development server on http://localhost:3000
```

Production build and local demo:

```bash
npm run build
npm start            # http://localhost:3000
```

## 5. Check

| Command | What it does | Safe to run? |
|---|---|---|
| `npm run lint` | ESLint | always |
| `npm run typecheck` | generates Next.js route types, then `tsc --noEmit` | always |
| `npm test` | unit tests (Node's built-in test runner) | always, no network |
| `npm run test:offline-app` | starts the app against local fixture prices, no Supabase | always |
| `npm run test:integration` | real Supabase + the app + fixture prices; creates and deletes test users | **only with a separate, disposable Supabase project** configured in `.env.integration` (see `.env.integration.example`). It refuses to run against the project in `.env.local` |
| `npm run build` | production build | always (needs internet for fonts) |

Database rules can also be checked in the **test** project with `supabase/tests/rls_check.sql` (it refuses to run anywhere else).

## 6. Demo limitations

- **Without Supabase variables** the home, search and game pages work; sign-up, login, the wishlist and price history are switched off.
- **Email:** Supabase's built-in sender has a very low hourly limit and only delivers to members of your Supabase organisation. For a demo, sign up with your own address, or create users in the dashboard with "Auto Confirm User". Real users need custom SMTP.
- **Prices are live** from CheapShark and change; responses are cached for 10 minutes. If CheapShark is down or rate-limits, pages show a "try again" state instead of prices.
- **Price history** contains only real observations: one per game per UTC day, recorded when someone opens a game page. It starts on the day collection was switched on; nothing is backfilled.

## 7. Keeping a known-good version (submission)

1. `git status` must show nothing unexpected. **New files must be added too** (`git add <file>`): a commit with only the changed files can miss a new module and fail to build on a fresh clone.
2. Run the checks in section 5 (at least lint, typecheck, `npm test`, build).
3. Commit, then mark the exact version you submit with a tag, e.g. `git tag submission-v1` and `git push origin submission-v1`. A tag never moves, so you can always get back to it with `git checkout submission-v1`.
4. Prove it rebuilds: clone the tagged version into a new folder and follow sections 2–5 from scratch (no copied `node_modules`, `.next` or env files except the ones you create).
5. Record the tag, the commit id and the deployed URL in `TESTING.md`.

Never part of the repository: `.env.local`, `.env.integration`, `node_modules/`, `.next/`, editor folders (`.idea/`, `.vs/`, `.vscode/`) and machine-specific launch settings (`.claude/launch.json`). `.gitignore` already excludes them.

## 8. Project structure

```
app/          routes: pages, layouts, Server Actions, the /auth/confirm route
components/   UI components
lib/          CheapShark client, Supabase clients, deal logic, validation, formatting
supabase/     migrations/ (database), templates/ (email), tests/ (SQL checks)
tests/        unit tests (*.test.ts) and the integration test with fixtures
proxy.ts      refreshes the login session on every request, protects pages
```

## 9. Release

Live: https://game-deal-brown.vercel.app (Vercel, production, deployed from `main`). Checks of the live site: [`TESTING.md` §3.0.13](TESTING.md).

1. **Database first:** apply every migration in `supabase/migrations/` to the Supabase project the site uses (order in §3.2), and check it with [`DATABASE.md`](DATABASE.md).
2. **Vercel → Settings → Environment Variables (Production):** the variables from §3.1. `SITE_URL` = the public address without a trailing slash (type *Config*); `SUPABASE_SECRET_KEY` as type *Secret*. `SITE_URL` is read during the build (security headers, `robots.txt`), so set it **before** the build that should use it, or redeploy afterwards.
3. **Supabase → Authentication → URL Configuration:** Site URL = the public address; Redirect URLs: keep `http://localhost:3000/**` and add `https://<your-app>.vercel.app/**`.
4. **Deploy:** every push to `main` builds a new production deployment.
5. **Smoke test** on the public address: home page, search, a game page, `/robots.txt`, `/sitemap.xml` and the canonical link (no `localhost`); sign up (the email link must open `/account` on the public address), log in, add to wishlist, set a target price, refresh, log out.
