import { cap } from './capture.js';
import { createCaptureRepository } from './repo.js';

/**
 * Keep trigger orchestration separate from Forge SDK imports so integration
 * tests can exercise M1 storage, M2 capture, and the M3 deletion callback.
 * The manifest continues to use the team's single src/index.js entry point.
 */
export function createCaptureTriggers({ repository, jiraCollector, confluenceCollector, controls }) {
  const captureRepository = createCaptureRepository(repository);

  async function captureEvent(source, event, collector) {
    // Confluence ignoreSelf is rejected by the installed Forge linter. Preserve
    // the team's intended filtering at the handler boundary instead.
    if (source === 'confluence' && event?.selfGenerated) {
      return { status: 'ignored', reason: 'self_generated' };
    }
    const entity = source === 'jira' ? event?.issue : event?.content;
    if (!entity?.id) return { status: 'ignored', reason: `missing_${source === 'jira' ? 'issue' : 'page'}_id` };
    const sourceId = String(entity.id);
    const eventType = event.eventType;
    const deleted = source === 'jira'
      ? eventType === 'avi:jira:deleted:issue'
      : ['avi:confluence:deleted:page', 'avi:confluence:trashed:page'].includes(eventType);
    const actor = event.atlassianId || event.associatedUsers?.[0]?.accountId || 'unknown';
    const status = await cap(
      captureRepository, deleted ? async () => null : collector,
      source, sourceId, actor, new Date().toISOString(),
    );
    if (deleted) {
      // Preserve M1's integration with M3's fixture controls. Jira fixtures use
      // issue keys, whereas canonical evidence and ledger IDs use numeric IDs.
      await controls.handleSourceDeletion({ source, sourceId: entity.key || sourceId, actor });
    }
    const evidenceId = `${source}:${sourceId}`;
    return { status: status === 'new' ? 'captured' : status, evidenceId };
  }

  return {
    onJira: event => captureEvent('jira', event, jiraCollector),
    onConf: event => captureEvent('confluence', event, confluenceCollector),
  };
}
