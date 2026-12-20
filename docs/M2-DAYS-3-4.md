# M2 Days 3 and 4

Implements the Evidence Engine Engineer workstream on page 3 of the build plan.
The shared `/contracts`, M3 legal-control implementation, and UI source remain
unchanged. This supersedes the implementation-status notes in the merge handoff.

## Implemented

| Plan task | Implementation |
| --- | --- |
| Cursor-based, resumable release backfill | `src/backfill/run.js` checkpoints after each item; `source.js` uses Jira enhanced JQL search and Confluence CQL cursors. |
| Rule-based categorizer | `src/evidence/categorize.js` promotes the Day 1 rule ordering and explicitly maps all seven slugs to canonical categories. |
| G1–G4 pure functions and tests | `src/gaps/evaluate.js`, exercised by `tests/gaps.test.mjs`. |
| G5–G8, severity, and plain-language rationale | Same pure engine; stable finding IDs, explicit evaluation clock, canonical severity, and triage scores. |
| JSM incident linkage | Jira collector captures issue type, labels, and directional issue links. Incident fixes use explicit “is fixed by” / “is resolved by” relationships, configurable for the site. |
| Development information if the Day 1 spike was positive | Deferred: no positive verification was present in the spike. Remote-link metadata is preserved, but an external URL alone is not verified build/test evidence. |

## Runtime and ownership

`src/platform/runtime.js` is the deployed bootstrap. It binds M1's repository
to Forge KVS and the `disclosure-pack-jobs` queue. `src/platform/index.js`
remains the local in-memory factory/bootstrap used by the original platform tests.
The app entry point imports the durable runtime, never the in-memory fallback.

Product events and backfill jobs share an installation-scoped queue concurrency
key with limit 1. Ledger entry/head writes and backfill progress/processed markers
use KVS transactions. All M2 writes go through the repository. Any future M3/M1
writer that appends to the same ledger must join this serialization boundary or
introduce an equivalent atomic concurrency mechanism; a transaction by itself
does not make the read-head check a cross-worker lock.

Snapshots above the small-value threshold are split into immutable storage parts;
the descriptor is published after all parts. There is an explicit 64-part limit.
Oversized snapshots fail visibly and retain the backfill checkpoint.

The UI still reads its existing fixture endpoints. The new engine endpoints below
are available for M1/M4 integration. M3 must persist real LegalHold records and
hold memberships through the canonical repository for G7 to evaluate them.
Durable bundle assembly remains M3's work and deliberately fails if invoked
without an implementation, rather than reporting a successful stub bundle.

## Integration endpoints

These are Forge resolver names used with `invoke(name, payload)`.

1. `configureEvidenceEngine` — requires Jira global administrator permission,
   verified through the product API as the signed-in user. Payload:

   ```json
   {
     "includeJiraProjects": ["APP", "SUPPORT"],
     "includeConfluenceSpaces": ["ENG", "QA"],
     "m2": {
       "vulnerabilitySlaDays": 30,
       "customFields": {
         "riskApprover": "customfield_10001",
         "riskRationale": "customfield_10002",
         "detectedAt": "customfield_10003",
         "fixDueAt": "customfield_10004",
         "retentionExpiresAt": "customfield_10005"
       },
       "fixLinkDescriptions": ["is fixed by", "is resolved by"]
     }
   }
   ```

   These field IDs are examples: omit unmapped fields rather than copying them.
   A Jira user-picker approver uses its `accountId`; rationale is a plain string
   field. Missing approval information stays missing; labels and prose do not
   fabricate an approval. Detection falls back to creation time and fix due date
   falls back to Jira's `duedate`. Dates are parsed as ISO timestamps; date-only
   due dates use UTC midnight. An empty Confluence space list permits same-site
   pages selected by release labels or explicit remote links.

2. `registerEvidenceRelease` — requires administration of every configured Jira
   project. Payload is `{ "release": <canonical Release> }`. Required fields
   include `id`, `product`, `version`, `status`, and scope arrays `fixVersions`,
   `epics`, and `labels`. Use `shippedAt` and `frozenAt` for G1/G5. Empty selectors
   are rejected. Fix-version IDs and names are both quoted safely; prefer IDs
   where names may be renamed or ambiguous across projects.

3. `triggerReleaseSync` — payload `{ "releaseId": "rel-2.4" }`; returns the
   durable job record. It checks real project administration permission before
   enqueueing app-context collection. The existing `{ "version": "2.4" }`
   payload maps to `rel-2.4`. A canonical release must already be registered;
   the fictional UI fixtures are never silently used as a real capture scope.
   Requests deduplicate per release/hour. Repeating a failed/unfinished request
   in the same hour re-enqueues its saved job. A later run gets a fresh scope.

4. `getJobStatus` — payload `{ "jobId": "..." }`; restricted to the requesting
   account or an authorized project administrator. Inspect `summary.status`:
   `incomplete` means direct source reads were forbidden or not found, even if
   the queue job finished processing.

5. `getEvidenceEngineResult` — payload `{ "releaseId": "rel-2.4" }`; returns
   `{ summary, gaps }`, guarded by the same project-administration checks.
   This intentionally returns findings, not source snapshots.

## Backfill behavior

- Uses a snapshot of the release and settings for a stable run. Jira scope is
  bounded by the project allowlist and combines fix versions, epic keys/direct
  children, and release labels. An explicit admin JQL filter can override the
  selectors but is still intersected with the allowlist; omit `ORDER BY`.
- Includes subtasks, same-site Confluence remote links, release-labelled pages,
  and explicit incident-fix targets inside allowed Jira projects. General issue
  links do not recursively expand the release. Configured Confluence space
  boundaries are checked for direct links as well as label search.
- No source-provided URL is fetched. Only IDs and cursor values enter fixed
  Atlassian API routes. Short links, custom-field URLs, and cross-site pages are
  outside discovery coverage.
- Each chunk targets 20 work steps and a 60-second soft budget, below the
  manifest's 900-second worker limit. A hard interruption may replay the current
  source item; content deduplication prevents duplicate ledger entries. Individual
  source pagination is retried from that item, not from a partial snapshot.
- 403/404 responses record incomplete coverage and never imply deletion. Other
  failures preserve the checkpoint and propagate to Forge's retry system. 429
  and transient gateway errors get bounded Retry-After-aware retries.
- Safety caps are explicit: 5,000 items, 1,000 search pages, and a bounded
  checkpoint size. A source too large to collect inside the item budget or
  snapshot limit remains a visible failure requiring a narrower scope or a
  future sub-item checkpoint implementation.
- A committed per-run evidence manifest is read directly for evaluation, so a
  newly captured item is not lost merely because KVS prefix queries lag writes.
  Search itself remains permission-limited and eventually consistent: “complete”
  means the selected API pages were processed, not that inaccessible items can
  be discovered or that all historical source states were observed.

## Rule semantics

All rules receive canonical evidence, ledger, holds, settings, and an explicit
`evaluatedAt`. They do not make network calls or mutate input. Findings describe
missing evidence, never legal compliance. Rule toggles use `settings.ruleToggles`.

| Rule | Checks and important boundary | Severity |
| --- | --- | --- |
| G1 | Shipped defects without evidence of a pre-shipment fix or approval plus rationale, either directly or on linked captured risk evidence. Skips future/unshipped releases and defects created after shipment. | High |
| G2 | Completed Jira work without linked, captured test/build evidence in the release. Unrelated test documents and bare external URLs cannot close the finding. | Medium |
| G3 | Vulnerability detection/fix dates against a configured SLA (30 days by default): missing timeline, late completion, overdue work, or a planned fix beyond the SLA. Exact deadline is on time. | High |
| G4 | Each configured release epic needs linked design/architecture evidence. With no configured epics this rule has no subjects; that is not proof of design completeness. | Medium |
| G5 | Source updated after freeze, or a changed ledger event when source time is unavailable. First capture time alone is not an edit; the finding is a review flag, not a claim of tampering. | High |
| G6 | Design or explicitly source-adjacent evidence with confidentiality classification `none`. “Unclassified” here means counsel classification, not a request to hide the item. | Low |
| G7 | Active holds with deletion during the hold, expired/explicit retention exposure, or no preserved snapshot. Release/label scope and assigned hold IDs are supported; arbitrary hold JQL is not interpreted locally. | High |
| G8 | A captured field incident needs an explicit directional fix link to a captured completed fix. A generic “relates to” link or a “won’t fix” target does not satisfy it. | Medium |

Deleted-source records remain stored and visible. They do not automatically
satisfy the positive completeness checks G1–G4/G8; preserved snapshots remain
available for counsel review. Classification never removes an item from evaluation.

`scoreGaps` sums high=3, medium=2, low=1 for unresolved findings and returns
counts plus the readiness disclaimer. It is a prioritization score, not a legal
risk probability. Findings use stable IDs. Re-evaluation keeps acknowledgements;
a recurring resolved finding reopens. Findings no longer detected are retained
as `reviewRequired`, not silently auto-resolved. Existing unresolved findings
remain included in the score until reviewed.

## Verification and release

Run `npm test` for rule, collector, platform, backfill, runtime-wiring, original
spike, and M3 suites. Tests include forced interruption/restart, failed queue
continuation, short/empty cursor pages, duplicate delivery, incomplete coverage,
520 items across reconstructed workers, large snapshot round-trips, and denied
configuration/sync permissions. REST and Forge SDK calls are mocked in integration
tests; a live-site timeout/retry test has not been performed.

Manifest changes add the approved `write:confluence-content` required for the
existing trash/delete events and `search:confluence` for release label discovery.
No content-writing collector or external egress was added. Forge lint succeeds
with `--environment development --approve MAJOR_VERSION_RULE`; the approval is
for validating the intended permission change, not a deployment.

After code review, an authorized release must deploy and then upgrade the intended
installation for the new scopes. Confirm Jira/Confluence installation and product
access on the target site. Forge storage is installation-scoped; separate product
installations are not a shared database. The Jira-hosted backfill captures both
products into its own repository when cross-product access is available. Separate
Confluence trigger storage must not be assumed to appear in Jira automatically.
M1 should validate that topology on the integration site before claiming live
cross-product event coverage. No deployment or installation is part of this work.

References: [Forge Async Events](https://developer.atlassian.com/platform/forge/runtime-reference/async-events-api/),
[KVS transactions](https://developer.atlassian.com/platform/forge/storage-reference/kvs-transactions/),
[Jira enhanced search](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/),
[Confluence CQL search](https://developer.atlassian.com/cloud/confluence/rest/v1/api-group-content/#api-wiki-rest-api-content-search-get),
[Confluence event scopes](https://developer.atlassian.com/platform/forge/events-reference/confluence/).
