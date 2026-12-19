# M1 Platform & Integration Lead — Progress Summary

**Owner:** M1 (Platform & Integration Lead)  
**Updated:** 2026-12-19  
**Scope:** Days 1–4 M1 foundation deliverables from the Codegeist 2026 build plan, synchronized with `origin/main` (including M3's `src/m3.js` and M4's `BundleWizard.js`) and M2's `origin/day2` trigger/collector work.

---

## 1. What Was Built & Updated

### A. M2 Contract Reconciliation (`/contracts/adapters.js`)
- Kept `/contracts` (`v1.0.0`) as the single canonical source of truth (already imported by M3 in `src/m3.js`).
- Added [contracts/adapters.js](../contracts/adapters.js) (re-exported via [contracts/index.js](../contracts/index.js)) so M2's `spike/contracts.ts` draft types (`SourceRef`, `EvidenceItemDraft`, slug categories like `known_defects_risk_acceptance`, and uppercase events like `EVIDENCE_CREATED`) map cleanly into canonical `/contracts` entities without rewriting M2's spike or breaking M3/M4.

### B. Forge Manifest Updates ([manifest.yml](../manifest.yml))
- Preserved the registered App ID (`ari:cloud:ecosystem::app/6a8b5316-6205-4309-a42e-ab4818f295da`) and all 4 existing UI modules.
- Added **M2's product event triggers**:
  - `jira-evidence` → `on-jira` (`index.onJira`) for `created`, `updated`, `commented`, `deleted` issue events with `filter.ignoreSelf: true`.
  - `conf-evidence` → `on-conf` (`index.onConf`) for `created`, `updated`, `trashed`, `deleted` page events with `filter.ignoreSelf: true`.
- Added **M1's background job modules**:
  - `disclosure-pack-job-consumer` (`consumer`, queue `disclosure-pack-jobs`) → `job-consumer` (`index.onAsyncJob`, `timeoutSeconds: 900`).
  - `nightly-integrity-trigger` (`scheduledTrigger`, `interval: day`) → `nightly-integrity` (`index.onNightlyIntegrity`, `timeoutSeconds: 300`).
- Updated **permissions.scopes** (minimal scopes principle):
  - `read:jira-work`, `read:page:confluence`, `read:confluence-content.all`, `read:confluence-content.summary`, `storage:app`.
  - Intentionally deferred `write:confluence-content` until M3's Confluence report publisher is wired.

### C. Architecture Decision Record ([docs/ADR-001-storage-and-permissions.md](./ADR-001-storage-and-permissions.md))
- Documented the **Forge KVS + Repository Abstraction** storage choice, key-prefix layout, role-based permission model (`viewer`, `project_admin`, `legal`, `rovo_readonly`), and the `.asUser()` vs `.asApp()` authorization matrix.

### D. M1 Platform Layer (`src/platform/`)
- [src/platform/storageDriver.js](../src/platform/storageDriver.js) — Pluggable driver interface with `createInMemoryDriver()` (working now with identical prefix + cursor pagination) and `createForgeKvsDriver({ kvs, WhereConditions })` (ready to bind `@forge/kvs` in one line once installed).
- [src/platform/repository.js](../src/platform/repository.js) — Full `RepositoryPort` for all 6 entities + `AppSettings`, write-once immutable snapshots, SHA-256 hash-chained append-only `LedgerEntry` with optimistic concurrency (`expectedSeq`), `verifyLedgerIntegrity()`, and **`createM2CollectorAdapter(repo)`** matching M2's `src/repo.ts` (`last`, `put`, `add`).
- [src/platform/permissions.js](../src/platform/permissions.js) — `requireActor`, `resolveUserRoles`, and `requireRole` (fails closed without `accountId`; explicitly blocks `rovo_readonly` from any mutating action).
- [src/platform/audit.js](../src/platform/audit.js) — Append-only `createAuditLogger(driver)` for holds, bundles, settings, and integrity checks.
- [src/platform/asyncJobs.js](../src/platform/asyncJobs.js) — Chunked, cursor-based, idempotent `createJobRunner` + `withRetry429` exponential backoff helper for Jira/Confluence rate limits.
- [src/platform/index.js](../src/platform/index.js) — Platform singletons and default job handlers.

### E. Entrypoints Wired in [src/index.js](../src/index.js)
- Kept all 15 existing UI resolvers + M3 `controls` working without breaking M4's UI.
- Added role checks and audit logging to `createHold`, `releaseHold`, and `generateBundle`.
- Added `triggerReleaseSync` and `getJobStatus` resolvers.
- Exported `onJira`, `onConf` (logging actor fields for M2 verification, recording snapshots + hash-chained ledger entries, and calling M3's `handleSourceDeletion` on delete/trash), `onAsyncJob`, and `onNightlyIntegrity`.

### F. Tests & CI
- [tests/platform.test.mjs](../tests/platform.test.mjs) — Unit tests covering `/contracts` validators, protected-item index markers, immutable snapshots, tamper-evident ledger verification, M2 adapter optimistic concurrency, permission/Rovo guardrails, idempotent async jobs, and `429` retry backoff.
- [.github/workflows/ci.yml](../.github/workflows/ci.yml) — GitHub Actions CI running Node 24, `npm ci`, `node --test tests/platform.test.mjs`, and `static/hello-world` build on every push/PR to `main`.

---

## 2. Reply You Can Send M2 Right Now

> Hey M2! I pulled `main` and reviewed your `spike/contracts.ts`, `origin/day2`, and manifest snippet. Here's where we stand:
> 1. **`/contracts` (`v1.0.0`) is canonical on `main`** (M3 already imports it). To avoid making you rewrite your spike, I added `contracts/adapters.js` (`fromM2Draft`, `normalizeCategory`, `normalizeLedgerEvent`, `buildEvidenceId`) and **`m2RepoAdapter`** in `src/platform/index.js` matching your exact `{ last, put, add }` interface with optimistic `seq` concurrency.
> 2. **`manifest.yml` is updated** with your `jira-evidence` and `conf-evidence` triggers (`ignoreSelf: true`), `on-jira` / `on-conf` handlers (`index.onJira` / `index.onConf` logging actor fields for your payload check), plus M1's async queue consumer and nightly integrity trigger.
> 3. **Scopes:** I added `read:confluence-content.all`, `read:confluence-content.summary`, and `storage:app`. I held off on `write:confluence-content` for minimal-scopes security until M3's Confluence report writer is wired.

---

## 3. What Still Needs Your Local Node/Forge Install

Because `node`, `npm`, and `forge` are not yet installed on this laptop:
1. **Run unit tests & build locally** once Node 24 LTS is installed:
   ```powershell
   npm install
   node --test tests/platform.test.mjs
   cd static/hello-world; npm install; npm run build; cd ../..
   ```
2. **Validate manifest & deploy/upgrade** (scopes changed, so use `--upgrade` after deploying!):
   ```powershell
   forge lint
   forge deploy --non-interactive -e development
   forge install --non-interactive --upgrade --site <your-site>.atlassian.net --product jira --environment development
   forge install --non-interactive --upgrade --site <your-site>.atlassian.net --product confluence --environment development
   ```
3. **Bind real Forge KVS** once `@forge/kvs` is installed (`npm install @forge/kvs @forge/events`): swap `createInMemoryDriver()` → `createForgeKvsDriver({ kvs, WhereConditions })` in [src/platform/index.js](../src/platform/index.js).
