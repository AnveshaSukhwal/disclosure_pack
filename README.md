# Disclosure Pack

AI-assisted legal evidence management for companies that ship software.
Built on Atlassian Forge (Custom UI, React) for Codegeist 2026.

It collects evidence per release from Jira, Confluence and Bitbucket,
fingerprints it with hashes, flags potential documentation gaps, supports
trade-secret classification and legal holds, and generates a disclosure bundle.
Readiness tooling, not legal advice.

## Install
Installation link: PASTE-LINK-HERE
App ID: PASTE-APP-ID-HERE

## Where to find each part after installing
- **Project page:** a "Disclosure Pack" tab in any Jira space (Dashboard,
  Evidence, Gaps, Holds, Bundle).
- **Admin settings:** Jira settings, Marketplace apps, Disclosure Pack settings.
- **Issue panel:** open any work item, click the Apps icon beside the title,
  choose "Evidence status".
- **Confluence byline:** open any Confluence page; the Disclosure Pack item
  sits beside the author name.

## Demo data
The prototype runs on clearly labelled fictional fixtures served through
resolvers. Real data replaces them without UI changes.

## Run locally
For the merged M1/M2 runtime boundaries, validation commands, and Day 3 work,
see [M2 Day 3 handoff](docs/M2-DAY3-HANDOFF.md).
The implemented backfill, categorizer, gap rules, and integration endpoints are
documented in [M2 Days 3 and 4](docs/M2-DAYS-3-4.md).

cd static/hello-world
npm install
npm start      (dev mode with mocked bridge; use ?module=jira:adminPage etc.)

## Deploy
npm run build (in static/hello-world), then forge deploy and forge install.

### M2 Day 5 demo data

Run `npm run demo:seed` for a fictional two-release dataset (70 issues, 10 pages)
through the capture and gap engine. `npm run demo:reset` restores the local baseline.
See [M2 Day 5](docs/M2-DAY5.md) for expected findings, optional Atlassian source
seeding/reset, and the manual live-site setup checklist.
