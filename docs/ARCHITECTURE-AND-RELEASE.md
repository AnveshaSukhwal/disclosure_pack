# Disclosure Pack — Architecture & Release Runbook (Devpost Ready)

## 1. Architecture Summary (For Devpost Submission)

**Disclosure Pack** is a 100% Atlassian-native Forge application (zero external egress) that turns scattered Jira and Confluence engineering records into a tamper-evident, hash-verified legal readiness package for the revised EU Product Liability Directive.

```mermaid
flowchart LR
  subgraph Atlassian["Atlassian Cloud (Jira & Confluence)"]
    J["Jira Issues / Changelogs / Links"]
    C["Confluence Pages & Versions"]
    UI["Custom UI Modules (Project Page, Issue Panel, Admin, Byline)"]
    Rovo["Rovo Counsel Assistant (Read-Only)"]
  end

  subgraph Forge["Disclosure Pack (Atlassian Forge — Zero Egress)"]
    Trig["Product Triggers (onJira, onConf)"]
    Queue["Async Events Queue (disclosure-pack-jobs, 900s, concurrency=1)"]
    Res["Resolvers + Live Bridge + Permission Guards"]
    M2["Evidence Engine (Collectors, Canonical Hash, G1-G8 Gaps)"]
    M3["Legal Controls (Snapshot Holds, Trade-Secret Masking, Bundles)"]
    Cron["Nightly Scheduled Ledger Integrity Check"]
    Repo["M1 Repository Layer (Forge KVS + Chunked Immutable Snapshots)"]
  end

  J --> Trig
  C --> Trig
  Trig --> Queue
  Queue --> M2
  M2 --> Repo
  UI --> Res
  Res --> Repo
  Res --> M3
  M3 --> Repo
  Rovo --> Res
  Cron --> Repo
```

### Key Architectural Highlights
- **Contracts-First Design (`/contracts`):** Six canonical entities (`Release`, `EvidenceItem`, `LedgerEntry`, `Gap`, `LegalHold`, `Bundle`) with runtime validators and cross-team ports keep all five workstreams aligned.
- **Built for Forge Limits:** Interactive resolvers respond well within the 25s limit; release backfill and capture writes run via `@forge/events` (`disclosure-pack-jobs`, up to 900s) with `concurrency: { limit: 1 }` to serialize ledger appends, cursor-based chunking, idempotency keys, and `429` exponential backoff. Large snapshots (>180 KB) are stored across immutable parts.
- **Tamper-Evident Chain of Custody:** Every captured artifact is canonicalized, SHA-256 hashed, stored in a write-once snapshot, and chained into an append-only `LedgerEntry` (`prevHash -> entryHash`). A nightly `scheduledTrigger` verifies the chain.
- **Preserve, Never Conceal & Honest Limitations:** No API deletes or alters evidence. Trade-secret and privileged-review items stay visible in the index as **`Protected, pending counsel`**. Legal holds capture immutable snapshots and alert on source deletion (openly disclosing that Forge cannot block Jira/Confluence deletion). All outputs carry **`Readiness tooling, not legal advice.`**.
- **Defense in Depth:** Minimal scopes, zero external egress, `.asUser()` permission checks (`ADMINISTER` / `ADMINISTER_PROJECTS`), fail-closed actor validation, append-only audit logs, and a dedicated `requireReadOnlyAction` guard for Rovo/MCP.

---

## 2. Day 6 Production Release Runbook (PowerShell)

Run from `D:\Dev\Projects\disclosure_pack` after Node 24 LTS and `@forge/cli` are installed and all final M3/M5 PRs are merged to `main`:

```powershell
# 1. Verify latest main and run full test suite + UI build
git pull --ff-only origin main
npm install
npm test
npm run build:ui

# 2. Validate manifest syntax and scopes
forge lint

# 3. Deploy to production environment (NEVER use --no-verify)
forge deploy --non-interactive -e production

# 4. Install / upgrade on demo & clean smoke-test sites
forge install --non-interactive --upgrade --site <demo-site>.atlassian.net --product jira --environment production
forge install --non-interactive --upgrade --site <demo-site>.atlassian.net --product confluence --environment production

# 5. Tag the release candidate
git tag -a v1.0.0 -m "Disclosure Pack Codegeist 2026 release candidate"
git push origin v1.0.0
```

### Pre-Submission Smoke Test Checklist
- [ ] Fresh site install succeeds cleanly without scope errors.
- [ ] Demo seed script (`scripts/demo/cli.mjs`) populates `v2.4` and `v2.3` cleanly.
- [ ] Project Page Dashboard shows real captured evidence, G1–G8 gaps, and active hold banner.
- [ ] Evidence Detail drawer displays SHA-256 hash and hash-chained ledger history.
- [ ] Trade-secret tagged item remains in the index as `Protected, pending counsel`.
- [ ] Legal Hold captures snapshot and raises deletion alert when a held issue is deleted.
- [ ] Bundle generates manifest + CSV + report, and Integrity Check catches a tampered snapshot.
- [ ] Rovo Counsel Assistant answers demo prompts with citations, refuses mutations/legal advice, and ignores prompt injection.
- [ ] Readiness disclaimer (`Readiness tooling, not legal advice.`) and hold limitation notice are visible.
