# Budgetku Security Shield

Release policy: testing first; no production promotion without approval. No new paid services or credentials in source control.

## Phase 1
- Backup version retention policies; keep latest pointer updatable.
- Cross-origin write protection and private cache controls.
- Preview-only CSP observation and notification navigation safety.
- Regression tests for request and navigation controls.

## Release gates / follow-up
- Verify backup creation, restore, recurring entries, Gmail sync, login and PWA on staging with synthetic data.
- Inventory all database policies, grants and RPC ownership; test two isolated accounts and anonymous access.
- Move backup publication and Gmail token operations to server-only narrowly scoped storage access; deploy compatible code before restricting grants.
- Add MFA and recovery UX; enforce sensitive action authorization at the database boundary and preserve existing Google login.
- Configure edge rules in log mode and tune against actual traffic before enforcement; protect automated service traffic independently.
- Add dependency and secret checks, required CI and developer account MFA.
- External encrypted recovery copy requires separately provisioned credentials, retention and restore drill.
- Add privacy-preserving security event retention and admin-only monitoring; rule-based risk evaluation only after reliable signals.
- Confirm free-tier limits and isolate staging from production; do not create paid resources.

No secrets, actual customer data or production configuration are included here.

## Phase 1 follow-up
- Route Gmail ciphertext operations through an owner-verified server client.
- Apply the credential table grant migration only after confirming preview Gmail connect, sync, refresh and disconnect against staging. Until then the existing grants remain.
- Independent CI jobs scan changes for secrets and audit locked dependencies; never publish secret values or reports.
- The monthly budget UI test now scopes the assertion to the monthly component instead of rejecting a valid cycle history heading.

## Phase 2 — expensive authenticated request limits
The database-backed fixed-window counter limits manual Gmail sync, manual backup and both recovery write routes per authenticated account. Machine cron routes remain unchanged. The function has server-role execution only; no end-user grants. One bucket per user and action bounds storage growth. If the limiter is unavailable, these manual actions fail closed. Deploy the migration before the application and verify staging service credentials. Vercel firewall rules remain a separate release gate: start with preview-only log/rate rules, no challenge on machine endpoints, and review traffic before enforcing.
