# M3 release 2.4 demo

This subdirectory targets the team's isolated Forge development environment `aryan-m3`. The root app uses M4's Custom UI and in-memory team fixtures. Its fixture snapshots represent serialized fixture records and expire with the resolver instance. M1 repository, authorization and queue bindings and M2 production capture are still needed for the shared app.

## Local

From this folder with Node 24 or newer run `node local/server.mjs` and open http://127.0.0.1:4173/. Capture a hold, classify a row, simulate deletion, generate a bundle and verify. See standalone/README.md for the SQLite vault, provider, M4 calls and read-only M5 actions. Run `node standalone/test.mjs` and `npm test` for the local and simulated Forge checks.

## Development installation

This manifest already references the team app. Use the commands below from this directory with an authorized Forge contributor and site administrator account. Check installation status before installing. Use the existing aryan-m3 deployment if current.

```powershell
npm.cmd ci
npm.cmd run forge -- login
npm.cmd run forge -- install list
npm.cmd run forge -- install -e aryan-m3 -s anveisha.atlassian.net -p jira
npm.cmd run forge -- install -e aryan-m3 -s anveisha.atlassian.net -p confluence
```

For subsequent code updates run `npm.cmd run forge -- deploy -e aryan-m3 --non-interactive`. For this console, connect Jira and Confluence on the same site.

In Jira settings → Apps → Disclosure Pack M3 demo, enter approved demo project and space keys. Check destinations, select a simple issue type, prepare a run and save its ID. Capture release evidence, inspect the protected row, then publish and verify. To resume, enter the saved ID and refresh status. If a write has an unknown outcome, reconcile by run ID before starting another run.

Each run creates two Jira issues, two Confluence pages and three attachments as the signed-in Jira admin. Use a demo space with appropriate access. The gap and classification are fictional. Verification covers the stored copies against the KVS manifest. It trusts KVS and does not authenticate downloaded attachments. The nine steps run from the browser with checkpoints. Source deletion is outside the demo.
