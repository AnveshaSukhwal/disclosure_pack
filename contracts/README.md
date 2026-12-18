# Disclosure Pack — Shared Contracts (`v1.0.0`)

**Owner:** M1 (Platform & Integration Lead)  
**Change rule:** Only M1 approves changes to `/contracts`. Open a PR or ping M1 before altering any entity shape, enum, or interface so M2, M3, M4, and M5 never drift out of sync.

This folder is the single source of truth for data shapes, enums, validators, cross-team interfaces, and canonical mock fixtures. It is written in **vanilla ES-module JavaScript with JSDoc typedefs** and has **zero external dependencies**, so every workstream can import it immediately.

---

## File Map

| File | What's Inside |
| :--- | :--- |
| `constants.js` | Contract version, the 7 canonical evidence categories, classification enums & index labels, Gap Rules `G1`–`G8`, mandatory legal notices, roles, SLA bounds, and Forge platform limits (`25s / 55s / 900s`, Custom Entity limits). |
| `entities.js` | JSDoc `@typedef` schemas and factory helpers (`createEvidenceItem`, `createLegalHold`, `createBundle`, `getClassificationLabel`) for all 6 core entities (`Release`, `EvidenceItem`, `LedgerEntry`, `Gap`, `LegalHold`, `Bundle`) + `AppSettings`. |
| `validators.js` | Pure runtime validators (`validateRelease`, `validateEvidenceItem`, `validateLedgerEntry`, `validateGap`, `validateLegalHold`, `validateBundle`, `validateSettings`) returning `{ valid, errors }` plus `assertValid()`. |
| `interfaces.js` | Cross-team ports: M1 `RepositoryPort` & `AsyncJobPayload`, M2 `CollectorPort` & `GapEnginePort`, M3 `HoldEnginePort` / `ClassificationPort` / `BundleAssemblerPort`, M4 `RESOLVER_NAMES`, and M5 read-only `ROVO_ACTIONS`. |
| `fixtures.js` | Canonical v1 sample dataset (`CardioSense Firmware` `v2.4` and `v2.3`) covering all 6 entities, hash-chained ledger entries, and planted gaps (`G1`, `G3`, `G5`) that pass every validator. |
| `index.js` | Barrel export re-exporting all submodules. |

---

## The Six Core Entities

1. **`Release`** — `id`, `product`, `version`, `status`, `shippedAt`, `frozenAt` *(used by G5)*, `scope` (`fixVersions`, `epics`, `labels`, `jql`).
2. **`EvidenceItem`** — `id`, `source` (`jira` / `confluence` / `external`), `sourceId`, `category` *(7 canonical categories)*, `title`, `url`, `capturedAt`, `updatedAt`, `contentHash`, `snapshotRef`, `classification`, `classificationLabel`, `classificationHistory`, `holdIds`, `releaseIds`, `deletedInSource`.
3. **`LedgerEntry`** — Append-only hash chain: `seq` (`>= 1`), `prevHash` (`'GENESIS'` for `seq === 1`), `entryHash`, `evidenceId`, `event` (`captured` / `changed` / `deleted` / `held` / `released` / `classified`), `actor`, `timestamp`.
4. **`Gap`** — `id`, `releaseId`, `ruleId` (`G1`–`G8`), `severity` (`high` / `medium` / `low`), `evidenceIds`, `status` (`open` / `acknowledged` / `resolved`), `rationale`, plus `acknowledgeReason` (`>= 10` chars) and `resolvedEvidenceId` / `resolutionNote`.
5. **`LegalHold`** — `id`, `name`, `scope` (`release` / `jql` / `label`), `status` (`active` / `released`), `reason` (`>= 10` chars), `snapshotCount`, `deletionAlerts`, `createdBy`, `createdAt`, `releaseReason`, `limitationNotice`.
6. **`Bundle`** — `id`, `releaseId`, `holdId`, `status` (`queued` / `in_progress` / `completed` / `failed`), `generatedBy`, `generatedAt`, `manifestHash`, `counts`, `outputs` (`manifestRef`, `csvIndexRef`, `confluencePageId/Url`, `jiraIssueKey/Url`), `disclaimer`.

---

## Product Invariants Enforced by `/contracts`

- **Preserve, never conceal:** Nothing deletes or hides evidence. Items classified as `trade_secret` or `privileged_review` **stay in the index** with `classificationLabel = "Protected, pending counsel"`.
- **Snapshot-based legal holds:** Every `LegalHold` carries `NOTICES.HOLD_LIMITATION` stating that Forge preserves an immutable snapshot and alerts on source deletion, rather than blocking deletion in Jira/Confluence.
- **Plain-language gap wording:** A `Gap` means an expected record was *not found in the searched sources*, never a legal finding of non-compliance.
- **Readiness tooling & untrusted input:** Every `Bundle` and `ROVO_ACTIONS` spec carries `NOTICES.READINESS_DISCLAIMER` (`"Readiness tooling, not legal advice."`). Rovo actions are strictly **read-only** (`readOnly: true`), cite evidence links, and treat Jira/Confluence text as untrusted data.

---

## How Each Workstream Uses `/contracts`

- **M2 (Evidence Engine):** Import `EVIDENCE_CATEGORIES`, `GAP_RULES`, `createEvidenceItem`, `validateEvidenceItem`, `validateLedgerEntry`, and `validateGap`. Implement `CollectorPort` and `GapEnginePort` against `RepositoryPort` and `AsyncJobPayload` (chunked backfill for the 900s async limit).
- **M3 (Legal Controls & Bundles):** Import `CLASSIFICATIONS`, `PROTECTED_CLASSIFICATIONS`, `createLegalHold`, `createBundle`, `validateLegalHold`, `validateBundle`, and `NOTICES`. Implement `HoldEnginePort`, `ClassificationPort`, and `BundleAssemblerPort`.
- **M4 (Experience / UI):** Continue calling the existing 15 resolver names listed in `RESOLVER_NAMES` (`static/hello-world/src/api.js` stays unbroken). Note: `src/fixtures.js` currently uses 4 simplified prototype categories; M1 will adapt/migrate `src/index.js` onto the 7 canonical categories and Forge Storage in the next milestone.
- **M5 (Rovo & Story):** Build Rovo actions strictly matching `ROVO_ACTIONS` (read-only, citing `EvidenceItem.url`, appending `NOTICES.READINESS_DISCLAIMER`, and testing prompt-injection resistance against `FIXTURE_EVIDENCE` / `FIXTURE_GAPS`).
