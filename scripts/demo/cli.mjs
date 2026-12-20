import { mkdir, readFile, writeFile, rename, open, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { seedDemo } from './seed.mjs';
import { siteClient, newSiteState, seedSite, resetSite } from './site.mjs';

// A fixed, ignored directory prevents reset from being pointed at user files.
const root = resolve(fileURLToPath(new URL('../../', import.meta.url)), '.demo');
const action = process.argv[2];
const permitted = ['seed', 'reset', 'site-seed', 'site-reset'];
if (!permitted.includes(action)) throw new Error(`Usage: node scripts/demo/cli.mjs ${permitted.join('|')}`);
await mkdir(root, { recursive: true, mode: 0o700 });
const atomic = async (name, value) => {
  const target = join(root, name); const temporary = `${target}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, target);
};
const lockPath = join(root, 'command.lock');
const lock = await open(lockPath, 'wx');
try {
  if (action === 'seed' || action === 'reset') {
    // Reset regenerates just this artifact. No recursive deletion, source-site
    // writes, deployed storage changes, or changes to another member's fixtures.
    const { repository, ...result } = await seedDemo();
    const ledger = []; const snapshots = [];
    for (const item of result.evidence) {
      const page = await repository.listLedgerEntries({ evidenceId: item.id, limit: 100 });
      ledger.push(...page.items);
      for (const entry of page.items) {
        const ref = `snap:${item.id}:${entry.details.contentHash}`;
        snapshots.push({ ref, payload: (await repository.getImmutableSnapshot(ref)).payload });
      }
    }
    // Repository verification uses wall time for its check stamp. The exported
    // scenario is pinned to the rehearsal clock, while the result stays genuine.
    result.integrity.checkedAt = result.dataset.evaluatedAt;
    await atomic('local.json', { ...result, ledger, snapshots });
    console.log(`Local demo ready: 2 releases, 70 issues, 10 pages; G1/G3/G5; ${ledger.length} ledger entries.\n${join(root, 'local.json')}`);
  } else {
    if (!process.argv.includes('--apply')) throw new Error('Site writes require --apply and a disposable demo project/space. See docs/M2-DAY5.md.');
    const config = { site: process.env.DEMO_SITE, projectKey: process.env.DEMO_PROJECT_KEY,
      spaceId: process.env.DEMO_SPACE_ID, taskTypeId: process.env.DEMO_TASK_TYPE_ID, bugTypeId: process.env.DEMO_BUG_TYPE_ID };
    const request = siteClient({ ...config, email: process.env.ATLASSIAN_EMAIL, token: process.env.ATLASSIAN_API_TOKEN });
    let state;
    try { state = JSON.parse(await readFile(join(root, 'site.json'), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (state && JSON.stringify(state.config) !== JSON.stringify(config)) throw new Error('Site/config does not match the journal. Keep the original environment to resume/reset.');
    const save = value => atomic('site.json', value);
    if (action === 'site-reset') {
      if (!state) throw new Error('No site journal exists. Nothing will be deleted.');
      if (!process.argv.includes(`--confirm-run=${state.runId}`)) throw new Error(`Reset deletes seeded Jira issues and trashes seeded pages. Pass --confirm-run=${state.runId} to confirm this run.`);
      await resetSite(state, request, save);
      console.log('Seeded source records reset. Preserved Forge evidence was not deleted.');
    } else {
      if (state?.reset) {
        await atomic(`archive-${state.runId}.json`, state); state = null;
      }
      state ??= newSiteState(config, `dp-demo-${randomUUID()}`);
      await save(state);
      await seedSite(state, request, save);
      console.log(`Site source data seeded: ${state.runId}. Register the two releases from .demo/site.json; follow docs/M2-DAY5.md for workflow and historical scenario setup.`);
    }
  }
} catch (error) {
  console.error(error.message); process.exitCode = 1;
} finally {
  await lock.close(); await unlink(lockPath);
}
