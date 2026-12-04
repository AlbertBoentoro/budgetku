# Budgetku agent guidance

**Standing environment/login contract (user instruction 2026-12-01; supersedes 2026-11-09):**
- Read `docs/testing-login-contract.md` before changing preview, staging, deployment, or auth. Every user-facing preview opens directly in an isolated dummy guest session with **no manual account, email, password, or Google login**. Production remains Google OAuth. Verify fresh-browser entry, dashboard, affected feature and runtime errors before sharing a testing link; READY alone is insufficient. Global preview env defaults must point to staging. Local legacy tests may still use email/password.
- Do not tie staging login to Smart Restore feature flags. Do not route preview to production Supabase.

For the active Financial Integrity Phase 0 task, automatically read `docs/phase0-handoff.md` before work. This contains the user's existing approval scope, current PR, test evidence and remaining blockers. Do not ask the user to repeat the task or reproduce chat history.

All agents (orchestrator, planner, coder, reviewer, report writer) must follow `.kiro/steering/budgetku-workflow.md`. It defines the user's standing approval/scope rules, which actions are routine versus approval-gated, no-rework and single-run verification rules, tool-permission limits, workflow coordination, and reporting expectations. Read it before planning or editing.


## Codex delivery workflow

- Use Codex for implementation, debugging, and verification against this repository. Decisions from a planning chat should arrive as a short handoff: desired behavior, acceptance examples, out-of-scope changes, and the relevant link if available. Keep stable project rules here and follow the existing workflow preferences for approval; do not assume a request to implement also authorizes Git or deployment operations.
- Check the current branch, working tree, and any active work first. Preserve unrelated edits and continue the existing branch when it already owns the task. Otherwise work on one task branch, not `main`. Obtain approval for staging files in Git, committing, pushing, or opening a PR before doing those actions. Approval for a branch/PR is not approval for production.
- Verify only what the diff affects. For application code, run `npm run lint` and relevant tests via `npm test`; add regression coverage for changed behavior when practical. Run `npm run build` when relevant. For build/config changes, verify the affected build path; for guidance-only diffs, verify links/references and scope without claiming an app test. Record failures and checks you could not run.
- For an approved app preview, use Vercel Preview with staging Supabase and synthetic data; never use production data or credentials for testing. Follow `docs/testing-login-contract.md`: verify direct entry in a fresh browser with no manual login, dummy dashboard, the changed flow, reload, and runtime errors before calling the preview ready.
- Report what changed, what passed or remains unverified, and the PR/preview links when available. Stop before merging to `main`, promoting/deploying production, or applying production database changes. Wait for explicit approval for the specific release after preview review. If merging to `main` triggers production, treat that merge as a production deployment.

For UI/design, copy, accessibility, or responsive tasks, read `DESIGN.md` and `antislop.md` before planning or editing. Then read the relevant local skills below. This is a project-local manual installation; skip the upstream first-run install wizard. Explicit user instructions and the authorized task scope take precedence over third-party guidance.

<!-- antislop:start -->
## Anti-slop routing
- Core: `antislop.md` (identical to pinned upstream).
- UI: `.agents/skills/antislop-ui/SKILL.md`.
- Copy: `.agents/skills/antislop-copywriting/SKILL.md`.
- Accessibility: `.agents/skills/antislop-human/SKILL.md`.
- Responsive: `.agents/skills/antislop-layoutmobile/SKILL.md`.
- Comment cleanup only when requested: `.agents/skills/antislop-code/SKILL.md`.
- The packaged core is also at `.agents/skills/antislop/SKILL.md`; do not load both core copies.

Resolve during/after using the core's documented mode procedure. During applies while building; after audits existing UI and fixes only the findings the user authorizes. Do not change global settings as part of this project integration.
<!-- antislop:end -->

## Scope and evidence
Design guidance does not authorize new features or changes to auth, Supabase, persistence, routing, calculations, or business logic. Preserve the installed stack, existing user edits, and design tokens. Report existing defects outside the task rather than expanding scope to satisfy a gate. Do not replace Geist or Lucide solely because a library is common: justify readable typography and meaningful icons.

For actual UI changes, declare a Design Read and run the upstream four-block Delivery Gate with concrete evidence. Verify affected controls, supported themes, keyboard focus, empty/loading/error states, long IDR amounts, and mobile reflow. Never claim a UI PASS from lint alone. If a check is unavailable, report it as unverified and the UI as incomplete; do not invent evidence or silently suppress a failure. Guidance-only changes require file/reference verification, not a fabricated UI audit.

Use the existing `npm run lint` for source changes and `npm run build` when appropriate. Anti-slop is agent guidance, not an ESLint plugin. Never present the current UI as compliant merely because these files were installed.

## Request-time Supabase reads
Render code (pages, layouts, server components) that calls `createClient()` from `@/lib/supabase/server` must start that function with `await connection()` from `next/server`. With `partialPrefetching`, the clock read inside the Supabase client is rejected before `connection()`. `npm run lint` enforces this with `budgetku/connection-before-supabase` (`eslint-rules/connection-before-supabase.mjs`).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
