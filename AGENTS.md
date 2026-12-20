<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# AGENTS.md — instructions for AI coding agents

Read `PROJECT_SPEC.md` first. It is the source of truth.

## Context
University coursework. The student must defend the code in person, so **clarity beats cleverness**. Prefer simple, well-commented, conventional code over abstractions.

## Stack
Next.js (App Router, TypeScript), Tailwind CSS, Supabase (Postgres + Auth via `@supabase/ssr`), zod, deployed on Vercel. Do not add other frameworks or state libraries without asking.

## Hard rules
1. **CheapShark is called only on the server** (`lib/cheapshark.ts`, route handlers, server components). Never from client components.
2. Cache CheapShark responses (`fetch(..., { next: { revalidate: 600 } })`). Be gentle with their rate limits.
3. Validate all user input and route params with zod.
4. Secrets only in `.env.local` / Vercel env vars. Never commit them. Keep `.env.example` updated.
5. Every table has Row Level Security enabled. Put SQL migrations in `supabase/migrations/`.
6. Every page: `generateMetadata`, semantic HTML, one `<h1>`, alt text on images.
7. Mobile-first. Check layouts at 360 px width.
8. Every data view has loading, empty and error states.
9. Stay inside MVP scope (spec §3). Out-of-scope features need explicit approval.

## Structure
```
app/            routes (page.tsx, layout.tsx, api/*/route.ts)
components/     UI components
lib/            cheapshark.ts, supabase/{server,client,middleware}.ts, dealLogic.ts, validation.ts
supabase/       migrations/
middleware.ts   session refresh + protected routes
```

## Git ownership and permissions
- The repository belongs to the student. You are a development tool, not a contributor.
- Never run `git commit`, `git push`, `git merge` or create PRs. The student reviews and commits all changes herself.
- Never add `Co-Authored-By` or "Generated with ..." lines to anything.
- Never change `git config` (user.name, user.email or anything else).
- Never add collaborators, change repository visibility, ownership, branch protection or GitHub settings.
- You may run read-only git commands (`git status`, `git diff`, `git log`) and suggest a commit message.

## Workflow
- One feature per task. When done, stop and report: files changed, how to test, and a suggested commit message (e.g. `feat: wishlist add/remove`).
- Before reporting: run `npm run lint` and `npm run build`, and list what to test manually.
- When reporting, list every **new (untracked) file** the commit must include. A commit of only the changed files can miss a new module and break a fresh clone.
- Short comment at the top of each non-trivial file explaining what it does and why — the student will use these to write the report.
- When you make a design decision, add one line to `DECISIONS.md` (decision + reason). This feeds the report's "selection of techniques" section.
