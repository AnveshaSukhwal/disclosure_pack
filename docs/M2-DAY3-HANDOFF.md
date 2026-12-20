# M2 Day 3 starting point

Historical merge baseline. Day 3/4 implementation and current validation are
documented in [M2 Days 3 and 4](M2-DAYS-3-4.md); the pending-work sections below
describe the repository before that implementation.

The integration combines locally available `origin/main` at `1d147e5`,
`spike/day1-collectors` at `2a31175`, and `day2` at `f280e7e`.
Both M2 branches retain their original history. Remote freshness could not be
confirmed: Git HTTPS authentication was unavailable, and the connected GitHub
app returned 404 for this repository. Fetch and reconcile remote changes before
pushing; do not force-push.

## Runtime boundaries

- `src/index.js` is the sole Forge entry point. M1's resolvers, async consumer,
  integrity job, and M3 controls remain there. The conflicting `src/index.ts`
  has been replaced by the explicit `src/triggers.js` capture integration.
- `src/collectors/jira.js` and `confluence.js` retain M2's full snapshot collectors,
  converted to vanilla JavaScript. They run as the app for product events;
  do not call them from a user-facing resolver without authorization checks.
- `src/capture.js` handles canonical content hashes, unchanged-content deduplication,
  and bounded append retries. `src/repo.js` adapts collector output through M1's
  repository, preserving first capture time, classifications, holds, and releases.
- M1's `src/platform/repository.js` owns persisted ledger entries and their hash
  format. `/contracts` is unchanged. `src/evidence/ledger.ts` remains the tested
  Day 2 prototype, not the runtime ledger format.
- Only explicit deletion/trash events mark evidence deleted. API 403/404 errors
  leave prior evidence intact. Confluence pagination now includes all returned
  labels and versions. Confluence self-generated events are ignored in code
  because the installed Forge linter rejects its manifest `ignoreSelf` filter.
- The team UI and M3 legal-control implementation are preserved. Source capture
  does not yet replace their fixture-backed data.

## Checks

From the app root:

```sh
npm ci
npm ci --prefix spike
npm ci --prefix static/hello-world
npm test
npm run build:ui
forge lint --environment development
```

The merged suites contain 113 passing tests: 9 platform/capture, 24 M2
collector/ledger, 74 Day 1 spike, and 6 M3 tests. Spike TypeScript checking and
the UI production build pass. CI runs all these tests and builds the UI.
The UI's local `.npmrc` preserves legacy peer resolution for its existing
React 16 / React Scripts dependency tree; dependency modernization is separate
work. Its build still reports upstream Babel and stale Browserslist warnings.

Forge lint remains blocked by M1's existing Confluence trash/delete subscriptions:
they require `write:confluence-content`. Automatic approval review blocked adding
that broad permission without explicit user approval. The scope is unchanged.
After approval, add the documented scope, rerun lint, and arrange an authorized
deployment followed by an installation upgrade on the intended site. Forge also
reports a major-version approval relative to the existing deployment. No app was
deployed or installed during this merge.

## Day 3 work and M1 coordination

1. Implement resumable release backfill in the `BACKFILL_RELEASE` handler in
   `src/platform/index.js`, using the cursor contract from
   `contracts/interfaces.js`. Day 1's scope plan and REST client are in `spike/`.
2. Promote the Day 1 categorizer into the runtime and map its seven slug values
   explicitly to canonical category labels. The spike's `design_architecture`,
   `risk_decisions`, `known_defects`, `security_vulns`, `field_incidents`, and
   `change_history` names are not all recognized by M1's draft adapter. Do not
   silently rely on its fallback category. Jira currently uses the change-history
   default, and Confluence uses design/architecture.
3. Add G1–G4 as pure functions returning canonical Gap entities, with rule tests.
4. Coordinate with M1 on durable storage, actual queue dispatch, and UI reads:
   the platform still bootstraps an in-memory driver, and backfill/bundle handlers
   are stubs. The repository's sequence check and writes are not an atomic
   transaction; tests cover sequential replay and retry behavior, not concurrent
   cross-invocation guarantees. Snapshot, evidence, and ledger writes likewise
   need transactional/recovery design before production use.
5. Budget collector pagination and API retries for the resumable worker; current
   collectors read an entire issue/page and do not persist a mid-item checkpoint.
   Live-site capture, permissions, and timeout-resume behavior need integration
   testing once durable storage and queue wiring are in place.

The pre-existing `Day3` branch still points to Day 1. Start a fresh branch from
the merged `main` (for example, `git switch -c m2/day3`) rather than continuing
that stale branch without merging main first.

## Platform references

- [Confluence event scopes](https://developer.atlassian.com/platform/forge/events-reference/confluence/)
- [Trigger configuration](https://developer.atlassian.com/platform/forge/manifest-reference/modules/trigger/)
- [Confluence REST v2](https://developer.atlassian.com/cloud/confluence/rest/v2/)
