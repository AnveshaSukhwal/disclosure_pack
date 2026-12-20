# Disclosure Pack — M1 Day 5 Security & Compliance Review

**Reviewer:** M1 (Platform & Integration Lead)  
**Date:** 2026-12-21  
**Baseline Commit:** `cefa337` + M1 live-bridge & read-only guard updates  

---

## 1. Scope Audit (`manifest.yml`)

| Scope | Why It Is Present | Minimal? |
| :--- | :--- | :--- |
| `read:jira-work` | Read Jira issues, changelogs, comments, links, and project permissions | Yes |
| `read:page:confluence` | Read Confluence pages & versions (v2 API) | Yes |
| `read:confluence-content.all` | Read Confluence content metadata/versions (v1 API) | Yes |
| `read:confluence-content.summary` | Read Confluence summaries for collectors | Yes |
| `search:confluence` | CQL label search for release-scope discovery | Yes |
| `write:confluence-content` | Required by Forge for `avi:confluence:trashed:page` & `avi:confluence:deleted:page` trigger subscriptions | Yes (Forge requirement) |
| `storage:app` | Forge KVS persistence for entities, immutable snapshots, ledger, jobs, audit log | Yes |

**Egress Audit:** `permissions.external` is **absent**—the app makes **zero outbound external network calls** (no-egress compliant).

---

## 2. Authorization & Permission Boundaries

- **Admin & Backfill Endpoints (`src/backfill/authorize.js`):**
  - `configureEvidenceEngine` checks Jira global `ADMINISTER` via `api.asUser().requestJira('/rest/api/3/mypermissions?permissions=ADMINISTER')`.
  - `registerEvidenceRelease`, `triggerReleaseSync`, and `getEvidenceEngineResult` verify `ADMINISTER_PROJECTS` for every configured Jira project via `.asUser()`.
- **Mutating Legal/Gap Endpoints (`src/index.js` + `src/platform/permissions.js`):**
  - `createHold`, `releaseHold`, `generateBundle`, `acknowledgeGap`, and `resolveGap` all run `requireRole(context, [ROLES.LEGAL, ROLES.PROJECT_ADMIN])`, fail closed when `context.accountId` is missing, and write append-only records via `auditLogger`.
  - **Advisory Note (Pre-Production):** `resolveUserRoles` currently defaults `strictRoleEnforcement` to `false` so single-site hackathon testers without a configured Atlassian Legal group can demo holds/bundles. Before Marketplace GA, enable `settings.strictRoleEnforcement = true` and verify group membership via `.asUser()`.
- **Read-Only Rovo / MCP Guard (`requireReadOnlyAction` in `src/platform/permissions.js`):**
  - Explicitly allowlists only actions in `contracts/interfaces.js -> ROVO_ACTIONS` (`readOnly: true`).
  - `requireRole` unconditionally rejects any caller with `ROLES.ROVO_READONLY` (`Forbidden: Rovo agent is strictly read-only...`).

---

## 3. Untrusted Input & Indirect Prompt Injection Defenses

- **UI Rendering:** React Custom UI (`static/hello-world/`) renders issue titles, rationales, and ledger text via standard JSX text interpolation (no `dangerouslySetInnerHTML`).
- **Protected Evidence Masking ("Preserve, never conceal"):** Both `publicEvidence` (`src/m3.js`) and `maskContractEvidence` (`src/platform/liveBridge.js`) keep `trade_secret` / `privileged_review` items visible in the index while replacing title/metadata/ledger details with `Protected, pending counsel`.
- **Rovo Prompt-Injection Guardrails (M5 verification required upon merge):**
  - All Jira/Confluence text passed to Rovo MUST be framed as untrusted data (`NOTICES.UNTRUSTED_INPUT_RULE`).
  - Every Rovo action MUST call `requireReadOnlyAction(context, actionName)` and append `NOTICES.READINESS_DISCLAIMER`.

---

## 4. Data Integrity & Chain of Custody

- **No Delete APIs:** `src/platform/repository.js` exposes zero delete methods for `EvidenceItem`, immutable snapshots, or `LedgerEntry`.
- **Write-Once Snapshots:** `putImmutableSnapshot()` refuses to overwrite an existing snapshot key and chunks payloads >180 KB safely across immutable parts.
- **Tamper-Evident Ledger:** `appendLedgerEntry()` chains `prevHash -> entryHash` with SHA-256 and optimistic `expectedSeq` concurrency, serialized through queue concurrency `limit: 1` in `src/platform/runtime.js`. `onNightlyIntegrity` verifies the full chain on schedule.

---

## 5. Open Items Before Final Production Deploy

1. **M5 Rovo merge check:** Confirm M5's `rovo:agent` / `action` handlers call `requireReadOnlyAction`, make no outbound calls, and pass the 30-prompt adversarial test set.
2. **M3 durable bundle check:** Confirm whether `ASSEMBLE_BUNDLE` in `src/platform/runtime.js` is wired to M3's durable storage handler or stays synchronous for the hackathon demo.
3. **Final scope lock:** Confirm with M3 whether `write:page:confluence` or `write:jira-work` is needed before deploying to production so judges/installers only approve scopes once.
