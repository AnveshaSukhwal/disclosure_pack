# M2 Day 5 — reproducible demo data

The build plan's Day 5 deliverable is implemented in `scripts/demo/`: fictional
AsterVale Devices, its PulseBridge infusion monitor, two releases, 70 issues,
10 Confluence-style pages, comments, verification relationships, and three
planted findings. No patient, customer, or real vulnerability data is used.

## Local rehearsal (works now)

From the repository root:

```sh
npm run demo:seed
npm run demo:reset
```

Each command writes `.demo/local.json` with the same baseline. Reset regenerates
only that artifact. Both commands run the existing Day 1–4 categorizer, capture,
canonical repository, ledger verification and gap service. The artifact contains
source records, canonical evidence, both versions of the changed item, ledger,
findings, summaries, and integrity results. It is an integration fixture for the
team, **not** a deployment or a replacement for M4's UI fixture endpoints.

| Record | Expected finding | Story |
| --- | --- | --- |
| `AVD-1` / `jira:1001` | G1, high | Shipped reconnect/acknowledgement defect, without a fix or structured risk acceptance. |
| `AVD-2` / `jira:1002` | G3, high | Synthetic diagnostic-session vulnerability fixed 45 days after detection, beyond the 30-day SLA. |
| `AVD-3` / `jira:1003` | G5, high | Battery acceptance threshold edited after the release freeze; both snapshots are retained. |

Release 2.4 has exactly three findings and score 9; release 2.5 has none. Every
completed work item has a linked verification page. Controls include a defect
fixed before shipment, a timely vulnerability fix, classified architecture,
and pre-freeze changes. All eight rules remain enabled. Existing Day 3–4 rule
semantics were not relaxed to achieve these results.

`tests/demo.test.mjs` verifies exact findings, clean controls, corrected findings,
G2 when a verification link is removed, idempotent reseeding, and both preserved
versions. Run it through `npm test` along with all existing suites.

## Optional Atlassian source seeding

The target site is not yet decided. No site requests have been executed.
The script creates real source records only when explicitly run with `--apply`.
It uses the operator's REST credentials; it does not add Forge permissions or
modify production collectors, shared contracts, existing fixtures, or UI code.

Prepare the following manually when the team chooses a site:

1. Create a disposable Jira software project and Confluence space for synthetic
   demo content only. Do not use a project under a real legal hold. The operator
   needs create/comment/link/delete permissions in Jira and create/edit/delete
   permissions in Confluence, with visibility of the entire demo space.
2. Identify the numeric IDs of that project's Task and Bug issue types and the
   Confluence space ID. Ensure Summary, Description, Labels and Comment are
   usable on creation and there are no additional required create fields.
   Create an API token in your Atlassian account's security settings; keep it
   local and never put it in source control, a command argument, or chat.
3. Set the environment in your terminal (replace the example values):

   ```sh
   export DEMO_SITE='https://YOUR-SITE.atlassian.net'
   export DEMO_PROJECT_KEY='DEMO'
   export DEMO_SPACE_ID='123456'
   export DEMO_TASK_TYPE_ID='10001'
   export DEMO_BUG_TYPE_ID='10004'
   export ATLASSIAN_EMAIL='your-account@example.com'
   read -rsp 'Atlassian API token: ' ATLASSIAN_API_TOKEN
   export ATLASSIAN_API_TOKEN
   ```

4. Run `npm run demo:site:seed -- --apply`. It creates 10 pages, labels them,
   creates 70 issues with comments, and links each issue to its verification
   page. It records actual IDs and two canonical release definitions in
   `.demo/site.json`. Re-running a completed seed makes no duplicate requests.
   Releases use unique run IDs and label/JQL scopes; Jira fix versions are not
   required. The workflow initially leaves issues at the project's default
   status; the script does not guess workflow transition IDs.
5. M1/M4 can use the existing `configureEvidenceEngine`,
   `registerEvidenceRelease`, `triggerReleaseSync`, `getJobStatus` and
   `getEvidenceEngineResult` resolvers described in [Days 3–4](M2-DAYS-3-4.md).
   Configure the actual project key and Confluence **space key** (the seeder uses
   a numeric space ID); register each `.demo/site.json` release. Confirm the
   deployed app has the approved Day 3–4 scopes and cross-product access first.
   The current shared UI still reads its original fixture endpoints, so live
   engine findings require that existing integration path; seeding alone does
   not switch the UI to durable storage.

## Reproducing gaps on a live site

Historical dates in `local.json` are explicitly synthetic. The site seeder does
not overwrite Jira's created/resolved/updated history or invent approval fields.
It exports live releases without historical shipment/freeze dates, so newly
created source records do not falsely appear to have shipped last month.

For a live rehearsal, use the actual issue IDs recorded in `.demo/site.json`:

- **G1:** keep the first Bug open. Record shipment on the canonical 2.4 release
  after the seed has finished; sync after that time. For a clean comparison,
  resolve the other Bug before that shipment timestamp and leave the planted
  Bug without structured approval/rationale.
- **G3:** create/configure the `detectedAt` date custom field described in the
  Days 3–4 guide. Set the planted vulnerability's detection date at least 31 days
  before its actual resolution and transition it to a fixed Done state. A normal
  Jira create request cannot manufacture an old resolution timestamp. Configure
  the control vulnerability with an in-SLA detection date and complete it too.
- **G5:** finish all other edits first, capture a baseline, then set the canonical
  release freeze to the current UTC time. After that timestamp, edit the planted
  battery-threshold issue and sync again. Verify two ledger versions and G5.
- **Controls:** transition other completed work as appropriate, retaining the
  verification links. Counsel-owned classification is set through the team's
  classification/storage integration; the collector intentionally does not
  infer it from labels or prose. Unclassified live architecture pages correctly
  produce G6 until that integration records classification. Do not disable G6
  to conceal these findings.

Live expected counts must be checked after these steps. The local exact three-gap
assertion is not a claim that arbitrary Jira workflows or site configurations
will produce identical results automatically.

## Site reset and interrupted operations

For the run ID printed by seed (also in `.demo/site.json`):

```sh
npm run demo:site:reset -- --apply --confirm-run=dp-demo-REPLACE-WITH-RUN-ID
npm run demo:site:seed -- --apply
```

Reset deletes only journaled demo Jira issues and trashes only journaled demo
pages. It checks project/run labels, page space/title/version, subtasks and visible
child content before deletion. Changed pages, child content, inaccessible records,
or mismatched ownership stop reset for manual review. It does not cascade, purge,
or erase Forge evidence, holds, or ledger history. Run in an idle disposable space
with full visibility; API permission filtering and concurrent edits prevent this
from being a cross-request atomic ownership guarantee. Edited pages used in a
rehearsal require manual review/removal rather than a bypass flag.

A reset followed by seed uses a fresh run ID and fresh canonical release IDs,
keeping previous preserved evidence out of the next rehearsal's scope. Source
reset is not a reset of installed Forge storage. Let any earlier sync finish
before resetting source data.

The local journal is checkpointed after each request and protected by an exclusive
command lock. Do not run commands concurrently or discard `.demo/site.json` while
source records exist. A timeout, HTTP failure (including 429), or crash leaves a
`pending` operation and stops retries: blindly repeating a create could duplicate
content. Inspect the named operation on the site. After confirming creation,
record its actual ID/title/key in the corresponding `resources` entry and clear
`pending`; if no request took effect, clear only `pending`. For a confirmed deleted
record, remove its resource entry and clear `pending`. A 404 alone does not prove
deletion because it can mean lost permission. Keep a backup of the journal before
manual reconciliation. After a crashed process, remove `.demo/command.lock` only
once you have confirmed no seed/reset process remains. Successful runs remove it.

## Verification status and references

Local and mocked API tests cover this implementation. No live seed, reset,
deployment or installation has been performed. No new dependencies or manifest
changes are required. Existing nonfatal Node module-type/build tool warnings are
not changed by this work.

API behavior was checked against official Atlassian references:
[Jira issues](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/),
[Jira remote links](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-remote-links/),
[Confluence pages](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page/),
[Confluence labels](https://developer.atlassian.com/cloud/confluence/rest/v1/api-group-content-labels/),
and [Confluence children](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-children/).
