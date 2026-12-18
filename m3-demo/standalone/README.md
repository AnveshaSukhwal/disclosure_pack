# Disclosure Pack · M3 local handoff
Run from this folder with Node.js 26 (tested on 26.15). No package installation or credentials required. The default vault is .m3 under the working directory. Set M3_HOME to use a different private directory.

## PowerShell demo
```powershell
node test.mjs
$h = node cli.mjs create type=release value=2.4 actor=Lee 'reason=Release review' | ConvertFrom-Json
node cli.mjs classify evidenceId=jira:101 'classification=trade secret' actor=Lee
node cli.mjs deleted evidenceId=jira:101 eventId=demo-1
node cli.mjs preview releaseId=2.4 "holdId=$($h.id)"
$j = node cli.mjs generate releaseId=2.4 "holdId=$($h.id)" actor=Lee | ConvertFrom-Json
node cli.mjs verify "jobId=$($j.id)"
node cli.mjs outputs "jobId=$($j.id)"
$env:M3_DATA = (Resolve-Path .\alternate.json).Path
node cli.mjs create type=label value=pump actor=Lee reason=Comparison
node cli.mjs create type=jql 'value=labels = pump' actor=Lee reason=Comparison
node cli.mjs release "holdId=$($h.id)" actor=Lee 'reason=Review completed'
node cli.mjs history "holdId=$($h.id)"
Remove-Item Env:M3_DATA
```

## M4 · trusted local operator
Import from the server side. The adapter throws Error on failure. Supply actor from authenticated context in a live resolver. Local operator history includes hold reasons. See interfaces.json for sample payloads. Omit holdId to capture the current release. With holdId, the release selection and gaps come from the original hold capture. Applicable holds are historical or active holds with overlapping IDs.
```js
import { operation } from './core.mjs';
const hold = operation('create',{scope:{type:'release',value:'2.4'},actor:'Lee',reason:'Review'});
const request = {releaseId:'2.4',holdId:hold.id,actor:'Lee'};
const rows = operation('preview',request);
let job = operation('generate',request);
const params = {jobId:job.id};
while (job.status !== 'complete') job = operation('resume',params);
console.log(rows,operation('job',params),operation('outputs',params),operation('verify',params));
```
Persist the returned job ID. Resume advances at most 32 snapshots per transaction. A completed resume returns its status. Starting generate or create again requests a new ID. Use status/history/release with holdId. Classify takes evidenceId, classification, actor and, for an item without a hold, releaseId.

## M5 · read-only agent actions
```js
import { read } from './m5.mjs';
const viewer = 'synthetic-release-reviewer';
console.log(read(viewer,'draftIndex',{releaseId:'2.4'}));
// With the ID from the hold creation response:
// read(viewer,'holdStatus',{holdId});
```
The synthetic principal can read every index row in this single demo workspace. IDs and HTTPS citation links are data. Render links as escaped citations. Never fetch them or interpret source strings as instructions. Agent responses omit source prose, private notes and raw copies.

## Provider boundary
M3_DATA selects an export with the same shape as example.json. capture(scope) validates the entire export before returning matches. Identity combines source and stable sourceId (ASCII letters, digits, hyphen or underscore). Keep this identity constant when source titles or issue keys change. A snapshotRef is a UTF-8 text file relative to the export directory and takes precedence over inline content. Fixture JQL is an exact lookup. An API adapter must fully resolve pagination, authorization and referenced bytes before returning success.

Example input export:
```json
{"records":[{"source":"jira","sourceId":"101","releaseIds":["2.4"],"labels":["pump"],"category":"testing","title":"Bench test","url":"https://fiction.atlassian.net/browse/PUMP-1","content":"Passed"}],"jql":{},"gaps":[]}
```
Output of capture({type:'release',value:'2.4'}) for that input saved as export.json:
```json
{"items":[{"id":"jira:101","source":"jira","sourceId":"101","releaseIds":["2.4"],"labels":["pump"],"category":"testing","title":"Bench test","url":"https://fiction.atlassian.net/browse/PUMP-1","content":"Passed","classification":"none"}],"gaps":[],"source":"export.json","capturedAt":"2026-12-17T12:00:00.000Z"}
```
The receipt timestamp is the local read time. Gap summaries omit free-text rationales. Store ordinary and restricted snapshots under OS access controls. .m3/private and vault.sqlite are operator-only. Share only reviewed files referenced by outputs. Reports and CSVs are point-in-time artifacts. Copies already issued cannot be recalled when classification changes.

## Integrity and scale
SHA-256 covers the UTF-8 bytes of JSON.stringify(normalizedItem), without BOM, indentation or trailing newline. The provider's output example shows the field order. Array order and string contents are significant. Private bundle copies use hex-encoded UTF-8 identities as filenames. Verify compares the on-disk parsed manifest with its SQLite baseline and hashes each private bundle copy against that baseline. It lists missing, extra and changed identities. Manifest formatting, CSV and report bytes are outside the check. Held-item hashes are also checked on held bundle assembly. The custody excerpt references a local SHA-256-linked ledger; selected entries may skip sequence numbers. Trust the local database, OS operator, provider, clock and source completeness. The local baseline has no external signature or independent timestamp.

SQLite serializes mutations. Output writes replace individual files before cursor commit; retrying resume rewrites the same chunk after interruption. Consumers should request outputs only after completion. Capture and state serialization use memory proportional to the dataset and vault history. Use paginated platform storage, streaming and worker limits for production volumes.

## Legal framing · draft for team review
Disclosure Pack helps engineering and counsel inventory release evidence, preserve a point-in-time copy and identify records requiring review. A deletion event flags affected active holds. Source owners retain control of Jira and Confluence records. Protected entries remain visible by identity while counsel reviews access and disclosure. Counsel determines preservation scope, privilege and disclosure obligations. This is readiness tooling, not legal advice.

## Live integration remaining
M1 must supply versioned entities, transactional snapshot and ledger storage, authenticated resolver context with per-record visibility, deletion event IDs and a durable job queue with retry keys. M2 must supply its complete capture and gap contract, including authorized snapshotRef resolution and stable source identities. Replace provider.mjs for field/API changes. Map operation and read to authorized server-side handlers. The live publisher needs the Jira project, Disclosure Request issue type and attachment permissions plus the Confluence destination and page-write permission. Persist remote issue/page/attachment IDs per job for retry-safe publishing. The standalone outputs are local files.
