# Collector interface status

`collector-interface.ts` and `contracts.ts` preserve the Day 1 design proposal.
They are not the canonical application schema; the team owns that in `/contracts`.

The merged runtime uses `src/capture.js` with a collector function returning
`{ b, i }`: `b` is the normalized snapshot body and `i` supplies evidence fields.
The repository adapter in `src/repo.js` supplies canonical entity defaults and
preserves legal-control metadata. Persisted ledger entries are created by M1's
repository, not the draft ledger types in this directory.

Return `null` only for an explicit source deletion event. A 403/404 from a source
API is not evidence of deletion and must surface as an error.

See [M2 Day 3 handoff](../docs/M2-DAY3-HANDOFF.md) before promoting the scope
resolver, categorizer, or REST-client spike into runtime code.
