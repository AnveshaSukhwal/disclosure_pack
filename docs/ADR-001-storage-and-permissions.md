# ADR-001: Storage Architecture, Permission Model, and API Auth Boundaries

**Status:** Accepted (Day 1–3 Baseline)  
**Owner:** M1 (Platform & Integration Lead)  
**Date:** 2026-12-19  

---

## 1. Context

Disclosure Pack stores six core entities (`Release`, `EvidenceItem`, `LedgerEntry`, `Gap`, `LegalHold`, `Bundle`), immutable evidence snapshots, audit logs, and `AppSettings` inside Atlassian Forge without external egress.

Platform constraints from the build plan:
- Interactive resolver timeout: **25s**; web triggers / Rovo actions: **55s**; async-event & scheduled functions: **900s**.
- Forge Custom Entity Store limits: max **20 entities**, **7 custom indexes** per entity, **50 attributes**, **25 operations** per transaction.
- Forge SQL availability varies by dev site and adds schema-migration overhead during a 6-day hackathon.

---

## 2. Storage Decision

**Decision:** Use **Forge KVS (`@forge/kvs`) with structured key prefixes and cursor pagination**, wrapped behind M1's **Repository Layer (`src/platform/repository.js`)** with a pluggable storage driver (`InMemoryDriver` for local/unit tests, `ForgeKvsDriver` for deployed Forge runtime).

### Why KVS + Repository Abstraction (instead of Forge SQL)
1. **Zero site-provisioning risk:** KVS works immediately on every Forge dev/integration/judge site with a single scope (`storage:app`).
2. **Simple key-prefix partitioning & pagination:**
   - `rel:<releaseId>` — Release records
   - `ev:<evidenceId>` — EvidenceItem records (e.g., `ev:jira:10042`, `ev:confluence:123456`)
   - `snap:<evidenceId>:<version>` — Immutable captured snapshots (write-once; never overwritten)
   - `led:<evidenceId>:<zeroPaddedSeq>` — Append-only hash-chained LedgerEntry records
   - `ledhead:<evidenceId>` — Latest sequence number + hash pointer for optimistic concurrency
   - `gap:<releaseId>:<gapId>` — Gap records
   - `hold:<holdId>` — LegalHold records
   - `bundle:<bundleId>` — Bundle records + artifact references
   - `job:<jobId>` — Async job state & idempotency keys (`idem:<idempotencyKey>`)
   - `audit:<timestamp>:<id>` — Append-only security/admin audit entries
   - `settings:global` — `AppSettings`
3. **Fits within Forge limits:** No custom-entity schema migration lock-in; batch operations chunk at <=20 items so we stay safely under transaction and timeout limits.
4. **Clean upgrade path:** Because M2, M3, M4, and M5 only call `RepositoryPort` (never `@forge/kvs` directly), we can swap in Custom Entities or Forge SQL later without touching feature code.

---

## 3. Permission Model & Role Checks

Every mutating resolver runs through `src/platform/permissions.js` before touching storage.

| Role | Who Gets It | Allowed Operations |
| :--- | :--- | :--- |
| **`viewer`** | Any authenticated Jira/Confluence user on the site | Read dashboard, evidence index (with protected items masked as `Protected, pending counsel`), gaps, holds, bundle metadata, and integrity verification results. |
| **`project_admin`** | Jira Project / Site Admins | Everything in `viewer` + save app settings, trigger release backfill sync, acknowledge/resolve gaps. |
| **`legal`** | Members of the configured Legal group (`settings.legalGroupId`) or Site Admins during hackathon setup | Everything in `viewer` + create/release Legal Holds, classify evidence (`trade_secret` / `privileged_review` / `confidential`), generate disclosure bundles, acknowledge/resolve gaps. |
| **`rovo_readonly`** | Rovo Agent actions (M5) | Strictly read-only subset (`ROVO_ACTIONS`). Cannot mutate, delete, release holds, or call external URLs. |

### Enforcement Rules
- **Fail closed on missing actor:** Any mutating resolver without `context.accountId` throws an authentication error.
- **No delete endpoints:** Consistent with *"Preserve, never conceal"*, no resolver or Rovo action exposes evidence deletion or ledger mutation.
- **Audit trail:** Every privileged action (`createHold`, `releaseHold`, `classifyEvidence`, `generateBundle`, `saveSettings`, `acknowledgeGap`, `resolveGap`) writes an immutable record via `src/platform/audit.js`.

---

## 4. `.asUser()` vs `.asApp()` Decision Matrix

| Operation | Auth Context | Why |
| :--- | :--- | :--- |
| Interactive Jira/Confluence API reads from UI resolvers (e.g., issue panel, manual refresh) | **`.asUser()`** | Automatically enforces the signed-in user's Jira/Confluence permissions—prevents leaking restricted issues/pages. |
| Forge Storage (`@forge/kvs`) reads & writes | **`.asApp()`** (SDK default) | Forge Storage has no user-scoped client API; M1's resolver permission layer enforces role checks first. |
| Product Event Triggers (`onJira`, `onConf`) & Scheduled Integrity Check (`onNightlyIntegrity`) | **`.asApp()`** | Background triggers have no interactive user session. Triggers only capture metadata/snapshots into app storage and enforce `filter.ignoreSelf: true`. |
| Chunked Async Jobs (`onAsyncJob` for backfill & bundle assembly) | **`.asApp()`** | Runs up to 900s in background; caller's role is verified when the job is enqueued, and `requestedBy` is recorded in the job envelope and audit log. |
| Rovo Agent Actions (M5) | **Read-only Repository** (and `.asUser()` if calling product APIs) | Strictly read-only; treats all Jira/Confluence text as untrusted data to block indirect prompt injection. |
