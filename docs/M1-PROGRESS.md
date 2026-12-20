# M1 Platform & Integration Lead — Final Code Status & Team Handoff (M1–M5)

**Owner:** M1 (Platform & Integration Lead)  
**Updated:** 2026-12-21  
**Status:** All M1 code, tests, security review, and Devpost architecture docs that can be completed without a local Forge deploy are **done**.

---

## 1. Completed M1 Deliverables

1. **Shared Contracts (`contracts/`):** Canonical v1 entities, validators, fixtures, cross-team interfaces (`RepositoryPort`, `ROVO_ACTIONS`, `RESOLVER_NAMES`), and M2 draft adapter (`contracts/adapters.js`).
2. **Forge Manifest & Runtime (`manifest.yml`, `src/platform/runtime.js`):** App ID preserved, all 4 UI modules, M2 Jira/Confluence triggers, `@forge/events` queue (`disclosure-pack-jobs`, 900s, concurrency `limit: 1`), nightly `scheduledTrigger`, real `@forge/kvs` storage driver, and minimal scopes with zero external egress.
3. **Platform Layer (`src/platform/`):**
   - `storageDriver.js` — `ForgeKvsDriver` + `InMemoryDriver`.
   - `repository.js` — Full `RepositoryPort`, write-once chunked immutable snapshots, SHA-256 hash-chained ledger with `verifyLedgerIntegrity()`, and `createM2CollectorAdapter`.
   - `liveBridge.js` — Bridges `src/index.js` UI resolvers (`getReleases`, `getReleaseSummary`, `getEvidence`, `getEvidenceDetail` with `ledger`, `getGaps`, `acknowledgeGap`, `resolveGap`, `getIssueEvidenceStatus`) onto real Forge KVS `repo` (accepting both `version` and `releaseId`, masking protected items as `Protected, pending counsel`, and falling back cleanly to fixtures when no real release is registered yet).
   - `permissions.js` — `requireActor`, `resolveUserRoles`, `requireRole`, and **`requireReadOnlyAction(context, actionName)`** (dedicated read-only guard for M5's Rovo/MCP actions).
   - `audit.js` — Append-only audit logger.
   - `asyncJobs.js` — Resumable chunked job runner with idempotency keys and `withRetry429`.
4. **Tests & CI (`tests/platform.test.mjs`, `.github/workflows/ci.yml`):** Unit tests for all validators, ledger tampering detection, M2 optimistic concurrency, `requireReadOnlyAction`, `liveBridge` end-to-end flow, and a **520-item pagination load test**.
5. **Documentation (`docs/`):**
   - [docs/ADR-001-storage-and-permissions.md](./ADR-001-storage-and-permissions.md)
   - [docs/M1-SECURITY-REVIEW.md](./M1-SECURITY-REVIEW.md)
   - [docs/ARCHITECTURE-AND-RELEASE.md](./ARCHITECTURE-AND-RELEASE.md) (Devpost Architecture section + Day 6 production release runbook)

---

## 2. Remaining Work Across the Entire Team (M1–M5)

### M1 — Platform & Integration Lead (You)
- [ ] Push this M1 commit to `main` and verify GitHub Actions CI passes green.
- [ ] Merge M5's Rovo module (and any final M3 scopes) into `manifest.yml` as soon as they open PRs.
- [ ] Run Day 6 production deploy (`forge lint` → `forge deploy --non-interactive -e production` → `forge install --upgrade`), generate the judge install link, run clean-site smoke test, and tag `v1.0.0`.

### M2 — Evidence Engine Engineer *(Mostly Done!)*
- [x] Collectors, canonical SHA-256 hash ledger, chunked backfill, G1–G8 gap engine, and Day 5 demo seed/reset scripts are all merged on `main`.
- [ ] Rehearse the one-command demo seed/reset on the shared integration/demo site and fix any live-site bugs found during smoke testing.
- [ ] Confirm rule reference / docs for Devpost if M5 needs them.

### M3 — Legal Controls & Bundle Engineer *(Action Needed!)*
- [ ] Wire durable storage holds & `ASSEMBLE_BUNDLE` handler into `src/platform/runtime.js` (currently `ASSEMBLE_BUNDLE` throws `"Durable bundle assembly is not yet registered by M3."` and `src/m3.js` runs on fixture arrays).
- [ ] Confirm **immediately** whether `write:page:confluence` (v2 Confluence report page) or `write:jira-work` (Jira "Disclosure Request" issue) is needed in `manifest.yml` before the final deploy.
- [ ] Finalize the legal limitations / threat model copy for Devpost and support demo rehearsal.

### M4 — Experience Engineer *(Nearly Done!)*
- [x] All 4 Forge modules, `BundleWizard.js`, and `contractAdapters.js` are merged on `main`.
- [ ] Verify the UI end-to-end against M1's newly wired live `repo` bridge (especially `EvidenceDrawer` showing `ledger` entries and live `v2.4` seeded data).
- [ ] Polish loading/empty/error states, confirm disclaimer visibility on every screen, and capture clean UI screenshots + clips for M5's 3-minute video.

### M5 — AI & Story Lead *(URGENT — Nothing on `main` Yet!)*
- [ ] **Push the Rovo Counsel Assistant (`rovo:agent` + read-only actions)** to GitHub and open a PR for M1 to merge into `manifest.yml` (use `requireReadOnlyAction` from `src/platform/permissions.js` or `runtime.js`).
- [ ] Verify the 30-prompt golden test set (including prompt-injection refusals, citations, and readiness disclaimer).
- [ ] *(Should-have)* Decide go/no-go on `rovo:mcp` module (cut Teamwork Graph stretch if behind).
- [ ] Record & edit the 3-minute demo video, assemble Devpost submission text (using M1's `docs/ARCHITECTURE-AND-RELEASE.md`), and submit before **Tue Dec 22, 12:00 PM PT (~1:30 AM IST Dec 23)**.
