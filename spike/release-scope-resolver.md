# Release-Scope Resolver Spec

## Purpose

Maps a `Release` record to a de-duplicated, ordered list of `SourceRef` items across Jira and Confluence, along with provenance tags explaining why each item is in scope.

## Contract Alignment & Sample Baseline

### `Release` contract (`spike/contracts.ts`)
Written against the current fields: `id`, `name`, `projectKeys`, `fixVersions`, `epicKeys?`, `labels?`, and `createdAt`.

- **`Release.fixVersions`:** Store numeric Jira version IDs (e.g., `"10001"` for `2.4`), not display names.
- **Recommended addition:** Add optional `shippedAt?: string` (ISO-8601) to support the "added after ship" rule below.
- **Resolver output fields:** `provenance: string[]`, `truncated?: boolean`, `checkpoint?`, `unresolvable?`, and `status?` live on the resolver result (or extend `SourceRef` / `EvidenceItem` once confirmed with M1).

### Sample baseline used in this spec
- **Jira project:** `SCRUM` (id `10000`, `simplified: true` — team-managed; company-managed not yet tested).
  - `SCRUM-4` (id `10003`, `Feature`): `parent: { id: "10000", key: "SCRUM-1" }` (Epic, `hierarchyLevel: 1`), `fixVersions: [{ id: "10001", name: "2.4" }]`, `labels: []`, `issuelinks` entry (`"relates to"` `SCRUM-5`, id `10004`), `subtasks: []`.
  - `SCRUM-2` (id `10001`, `Bug`): `fixVersions: [{ id: "10000", name: "2.3" }]`, `labels: ["wont-fix"]`, no parent, `subtasks: []`.
  - Changelog records Fix Version changes by **name string** (e.g., `None` → `"2.4"`).
  - Neither Jira sample currently has a Confluence link.
- **Confluence page:** Only version records exist for page `786433` (`"Release Notes 2.4"`, versions `1` and `2`, `body: {}`); labels, space ID, and page status are not included in those records.

---

## Jira Scope Rules

All Jira calls run via `requestJira` using `asApp` against `POST /rest/api/3/search/jql` (the legacy `/rest/api/3/search` endpoint is removed). Pagination uses `nextPageToken`, and `fields` defaults to IDs only unless explicitly listed. Confirm exact request-body field semantics against the official `SearchAndReconcileRequestBean` reference.

### Selectors
- Fix versions: `fixVersion in (10001)`
- Epic children: `parent in ("SCRUM-1")`
- Release labels: `labels in ("release-2.4")`
- Epic itself *(design choice — drop if only children are desired)*: `key in ("SCRUM-1")`

### Combined JQL
Build each clause only from populated `Release` fields. Never emit an empty `in ()` clause.

```jql
project in ("SCRUM") AND (
  fixVersion in (10001)
  OR parent in ("SCRUM-1")
  OR labels in ("release-2.4")
  OR key in ("SCRUM-1")
) ORDER BY key ASC
```

- **Version IDs over names:** Prefer numeric version IDs in JQL (names containing dots must be quoted if used).
- **Requested `fields`:** `["key", "summary", "issuetype", "parent", "subtasks", "fixVersions", "labels", "project", "updated"]`.
- **Epic children:** Use `parent in (...)` across project types. Atlassian is replacing `Epic Link` and `Parent Link` with `parent` in REST and JQL (`Epic Link` is no longer usable in new searches). Only the team-managed case is verified by sample data so far.
- **Sub-tasks:** `parent in (<epic>)` likely returns direct children only, excluding sub-tasks of those children (verify with test below). Read `fields.subtasks[].id` from the already-fetched issues instead of issuing a second query, and add them with provenance `jira:subtask-of:<parentId>`. Do not assume sub-tasks inherit `fixVersion`.
- **Provenance:** Computed client-side in a single query pass by comparing returned `fixVersions[].id`, `labels`, and `parent.key` against the `Release` selectors and `epicKeys`.
- **Paging & resuming:** Persist a checkpoint `{ phase, nextPageToken, idsSeen }` after each page. Treat `maxResults` as an upper bound; the API may return fewer items when many fields are requested.

---

## Confluence Scope Rules

Requires both app installation on Confluence and Confluence scopes (see **Unverified** below).

### (a) Pages carrying a release label
1. Resolve each label name to a label ID by paging `GET /wiki/api/v2/labels`.
2. Page `GET /wiki/api/v2/labels/{id}/pages?limit=<n>&cursor=<cursor>`, following the `Link: rel="next"` header. Results are limited to pages the caller can view.
3. **Fallback:** v1 CQL search via `GET /wiki/rest/api/content/search?cql=type=page AND label="release-2.4"`.

### (b) Pages linked from in-scope Jira issues
- **Remote links:** Call `GET /rest/api/3/issue/{id}/remotelink` per in-scope issue and extract the page ID from `object.url` (`.../pages/<id>/...`).
- **ADF text mentions *(optional, feature-flagged)*:** Issue descriptions and comment bodies use ADF (confirmed in sample comment). Parsing ADF nodes for Confluence page URLs is gated behind a flag because it enlarges every response.

### Known blind spots (cannot be discovered)
- Pages the app user cannot view.
- Short links (`/wiki/x/...`) unless explicitly resolved.
- Pages referenced only in custom fields or attachments.
- Plain-text links without a recognizable URL.
- Pages hosted on other Atlassian sites.

---

## De-duplication, Ordering & Size Guard

- **Canonical key:** `jira:<numericId>` or `confluence:<pageId>`. Store the numeric ID in `SourceRef.id` and the human-readable key in `SourceRef.key`. The source prefix is mandatory because numeric IDs collide across entity types (in the sample, project `SCRUM`, Epic `SCRUM-1`, and version `2.3` all have ID `10000`).
- **Merge rule:** Maintain one map keyed by canonical key with `provenance: string[]` stored as a sorted, unique list. Allowed provenance tags:
  - `jira:fixVersion:<versionId>`
  - `jira:label:<name>`
  - `jira:epic-child:<epicKey>`
  - `jira:epic:<key>`
  - `jira:subtask-of:<id>`
  - `confluence:label:<name>`
  - `confluence:remotelink:<issueId>`
  - `confluence:mention:<issueId>`
- **Ordering:** Sort by source (`jira` before `confluence`), then numeric ID ascending (numeric comparison, not string sort).
- **Size guard:** Enforce a configurable `MAX_ITEMS` cap (initial default: `5000`) and a per-run cap on `remotelink` calls. On breach, stop and return `truncated: true` along with the checkpoint. Never silently drop items—an incomplete legal evidence set must be visibly marked incomplete.

---

## Edge Cases

- **Moved between projects:** Moving an issue changes its key and drops it from `project in (...)`. Preserve identity by numeric ID and treat absence from a subsequent run as "left scope," not deleted. Epic children residing in other projects are excluded unless those projects are listed in `projectKeys`.
- **Archived or restricted items:** `asApp` only sees what its app user can browse; restricted items generally surface as `404` on direct fetch ("does not exist or you do not have permission") and are silently omitted from search. Never treat `404` or `403` as proof of deletion—record `unresolvable: { reason: "not_found_or_forbidden" }`, and never emit `EVIDENCE_DELETED` from the resolver.
- **Renamed fix versions:** Version IDs remain stable, but the changelog records display names, so a rename breaks name-based history matching. Resolve names to version IDs once at release creation and persist the IDs.
- **Added after shipping:** Re-resolve scope and diff against the previous run. Flag newly discovered items with `addedAfterShip: true` (using `Release.shippedAt` once added to the contract). Request `expand=changelog` only for new items to timestamp when they joined scope.
- **Empty scope:** If all selector fields (`fixVersions`, `epicKeys`, `labels`) are empty, refuse to run so a bare `project in (...)` cannot pull the entire project. If selectors are populated but match nothing, return `[]` with `status: "empty"` and a warning.
- **Pagination token failure:** If a valid `nextPageToken` returns `404`, restart that phase from page 1 and rely on canonical ID de-duplication.

---

## Test Plan

| # | Call / Check | Expected Result (from sample data) |
|---|---|---|
| 1 | `POST /rest/api/3/search/jql` with `project in ("SCRUM") AND fixVersion in (10001)` | Includes `10003` (`SCRUM-4`); excludes `10001` (`SCRUM-2`, version `2.3`) |
| 2 | Search `parent in ("SCRUM-1")`, then run the combined JQL | `10003` appears in both queries and merges once with provenance `["jira:epic-child:SCRUM-1", "jira:fixVersion:10001"]` |
| 3 | Search `labels in ("wont-fix")` (stand-in), then `labels in ("release-2.4")` | First returns `10001`; second returns `0` until an issue is labeled |
| 4 | Add label `release-2.4` to page `786433`; call `GET /wiki/api/v2/labels`, `GET /wiki/api/v2/labels/{id}/pages`, and CQL fallback | None before labeling; returns page `786433` (`"Release Notes 2.4"`) after labeling |
| 5 | Link page `786433` to `SCRUM-4`; call `GET /rest/api/3/issue/10003/remotelink` | Empty before linking; after linking, returns one entry with `object.url` containing `/pages/786433`. Record `application.type` and `globalId` |

In Test 5, also confirm that `SCRUM-5` (`10004`, `"relates to"` issue link) is **not** pulled into scope—`issuelinks` is deliberately excluded from the scope rules.

---

## Unverified Items

1. **Cross-product install & scopes:** Verify whether a Forge app installed on Jira receives Confluence scopes for `requestConfluence` `asApp` (community reports note per-product installs and `401 "scope does not match"` errors). Test by calling `GET /wiki/api/v2/pages/786433` `asApp` from a Jira-module resolver.
2. **Company-managed Epic children:** Test `parent in (<epic>)` on a company-managed project (fallback: Agile epic-issues endpoint).
3. **Sub-tasks of Epic children:** Add a sub-task to `SCRUM-4`; verify `parent in ("SCRUM-1")` excludes it, `fields.subtasks[]` lists it, and it has no inherited `fixVersion`.
4. **`fields: ["key"]` response shape:** Confirm exact response structure for `key` in `POST /rest/api/3/search/jql`.
5. **`ORDER BY key ASC` paging stability:** Verify ordering remains stable across multiple `nextPageToken` pages.
6. **v2 label lookup details:** Check whether `GET /wiki/api/v2/labels` supports a name filter, confirm the max `limit`, and test whether a dot in `release-2.4` is valid as a Confluence label.
7. **Remote-link payload shape:** Capture actual `application.type`, `globalId`, and `object.url` values in Test 5 (plus check behavior for a short-link URL).
8. **Issue ID stability on move:** Move `SCRUM-4` to another project and confirm `GET /rest/api/3/issue/10003` still returns ID `10003`.
9. **`asApp` issue security visibility:** Restrict an issue via a security level and compare `asApp` (`404`) against `asUser`.
10. **Confluence page status in label results:** Confirm whether archived or trashed pages appear in label lookup results and note the exact status filter parameter.
11. **`nextPageToken` lifetime:** Test resuming a saved checkpoint after ~1 hour between Forge invocations.
12. **Project versions endpoint schema:** Save and verify the exact response schema of `GET /rest/api/3/project/SCRUM/versions` (used to map version names to IDs at release creation).