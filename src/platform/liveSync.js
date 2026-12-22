/**
 * Live Jira & Confluence Auto-Discovery and Interactive Sync (M1 — Platform Lead).
 *
 * Solves the "stuck on sample data" problem on newly installed Forge sites:
 * - Reads the active Jira project key from Forge's resolver context
 *   (`context.extension.project.key`) and calls Jira/Confluence REST APIs using
 *   `.asUser()` (respecting the signed-in user's exact permissions).
 * - Auto-registers real Jira project versions (or a project-wide live release if
 *   no fixVersions exist yet) into M1's Forge KVS `repo`.
 * - Captures real Jira issues and Confluence pages through M2's canonical
 *   SHA-256 capture pipeline (`cap` + `createCaptureRepository`) and evaluates
 *   G1-G8 gap rules (`createGapService`) so live data flows immediately into
 *   M4's Dashboard, M3's Holds/Bundles, and M5's Rovo Counsel Assistant.
 */

import api, { route } from '@forge/api';
import { cap } from '../capture.js';
import { createCaptureRepository } from '../repo.js';
import { createGapService } from '../gaps/service.js';
import { facts as extractJiraFacts } from '../collectors/facts.js';
import { withRetry429 } from './asyncJobs.js';

function sanitizeVersionSlug(name) {
  return String(name || '')
    .trim()
    .replace(/^v/i, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'live';
}

function getProjectKeyFromContext(context, settings) {
  const fromContext = context?.extension?.project?.key;
  if (fromContext && typeof fromContext === 'string') {
    return fromContext.trim();
  }
  const fromSettings = settings?.scopeRules?.includeJiraProjects?.[0];
  if (fromSettings && typeof fromSettings === 'string') {
    return fromSettings.trim();
  }
  return null;
}

/**
 * Discovers real Jira versions for the current project and registers them as
 * `Release` records in Forge KVS (`repo`) if no real releases exist yet.
 * Safe to call on `getReleases`: returns `[]` if Jira API is unavailable.
 */
export async function ensureLiveReleasesFromJira({ context, repo, auditLogger }) {
  const existing = await repo.listReleases();
  if (existing.length > 0) {
    return existing;
  }

  const settings = await repo.getSettings();
  const projectKey = getProjectKeyFromContext(context, settings);
  if (!projectKey) {
    return [];
  }

  try {
    const versionsRes = await withRetry429(() =>
      api.asUser().requestJira(route`/rest/api/3/project/${projectKey}/versions`)
    );
    const versions = versionsRes && versionsRes.ok ? await versionsRes.json() : [];

    const created = [];
    if (Array.isArray(versions) && versions.length > 0) {
      for (const ver of versions.slice(0, 10)) {
        const slug = sanitizeVersionSlug(ver.name);
        const release = {
          id: `rel-${slug}`,
          product: projectKey,
          version: slug,
          label: ver.name.startsWith('v') ? ver.name : `v${ver.name}`,
          name: `Release ${ver.name}`,
          status: ver.archived ? 'archived' : ver.released ? 'shipped' : 'in_review',
          shippedAt: ver.released && ver.releaseDate ? `${ver.releaseDate}T00:00:00.000Z` : null,
          frozenAt: ver.releaseDate ? `${ver.releaseDate}T00:00:00.000Z` : null,
          scope: {
            fixVersions: [ver.name],
            epics: [],
            labels: [`release-${slug}`],
            jql: `project = "${projectKey}" AND fixVersion = "${ver.name}"`,
          },
          isSample: false,
        };
        await repo.saveRelease(release);
        created.push(release);
      }
    } else {
      // Project has no Jira versions configured yet: register a live project release
      // so real Jira issues in this project can be captured immediately.
      const release = {
        id: `rel-${projectKey.toLowerCase()}`,
        product: projectKey,
        version: projectKey.toLowerCase(),
        label: `${projectKey} Live`,
        name: `${projectKey} Current Release`,
        status: 'in_review',
        shippedAt: null,
        frozenAt: null,
        scope: {
          fixVersions: [],
          epics: [],
          labels: [],
          jql: `project = "${projectKey}"`,
        },
        isSample: false,
      };
      await repo.saveRelease(release);
      created.push(release);
    }

    // Persist discovered projectKey in settings so future syncs & triggers know the scope.
    const currentProjects = settings?.scopeRules?.includeJiraProjects || [];
    if (!currentProjects.includes(projectKey)) {
      await repo.saveSettings({
        ...settings,
        scopeRules: {
          ...(settings.scopeRules || {}),
          includeJiraProjects: [projectKey, ...currentProjects.filter((p) => p !== 'MED')],
        },
        updatedAt: new Date().toISOString(),
        updatedBy: context?.accountId || 'system',
        isSample: false,
      });
    }

    if (auditLogger) {
      await auditLogger.record({
        action: 'auto_discover_jira_releases',
        actor: context?.accountId || 'system',
        details: { projectKey, releaseCount: created.length },
      });
    }

    return created;
  } catch (err) {
    console.warn('ensureLiveReleasesFromJira skipped:', err?.message || String(err));
    return [];
  }
}

/**
 * Performs an immediate live capture of real Jira issues and Confluence pages
 * for a release using `.asUser()`, runs M2's canonical SHA-256 ledger capture
 * and G1-G8 gap evaluation, and persists everything into Forge KVS (`repo`).
 */
export async function runLiveInteractiveSync({ context, payload, repo, auditLogger }) {
  const actor = context?.accountId || 'system';
  const settings = await repo.getSettings();
  const projectKey = getProjectKeyFromContext(context, settings);

  // Ensure at least one real release exists in repo for this Jira project.
  const allReleases = await ensureLiveReleasesFromJira({ context, repo, auditLogger });

  const requestedVersion = payload?.version ? String(payload.version).trim() : '';
  const requestedReleaseId = payload?.releaseId ? String(payload.releaseId).trim() : '';
  let release =
    (requestedReleaseId && (await repo.getRelease(requestedReleaseId))) ||
    (requestedVersion && (await repo.getRelease(`rel-${requestedVersion}`))) ||
    allReleases[0] ||
    null;

  if (!release && projectKey) {
    const slug = sanitizeVersionSlug(requestedVersion || projectKey.toLowerCase());
    release = {
      id: requestedReleaseId || `rel-${slug}`,
      product: projectKey,
      version: slug,
      label: `v${slug}`,
      name: `Release v${slug}`,
      status: 'in_review',
      shippedAt: null,
      frozenAt: null,
      scope: {
        fixVersions: requestedVersion ? [requestedVersion] : [],
        epics: [],
        labels: [],
        jql: `project = "${projectKey}"`,
      },
      isSample: false,
    };
    await repo.saveRelease(release);
  }

  if (!release) {
    throw new Error('Open Disclosure Pack from a Jira project or configure Jira projects in Admin settings before syncing.');
  }

  const now = new Date().toISOString();
  const adapter = createCaptureRepository(repo, settings);
  const capturedItems = [];
  let jiraCount = 0;
  let confluenceCount = 0;

  // 1. Fetch real Jira issues matching the release scope (or project fallback if fixVersion returns 0).
  const fixVersions = release.scope?.fixVersions || [];
  const primaryJql = projectKey
    ? fixVersions.length > 0
      ? `project = "${projectKey}" AND fixVersion in (${fixVersions.map((v) => `"${v}"`).join(', ')}) ORDER BY updated DESC`
      : `project = "${projectKey}" ORDER BY updated DESC`
    : release.scope?.jql || 'ORDER BY updated DESC';

  const fetchJiraBatch = async (jql) => {
    const res = await withRetry429(() =>
      api.asUser().requestJira(
        route`/rest/api/3/search/jql?jql=${jql}&maxResults=40&fields=summary,description,issuetype,status,priority,resolution,labels,fixVersions,issuelinks,subtasks,created,updated,resolutiondate,reporter,assignee,comment`
      )
    );
    if (!res || !res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.issues) ? data.issues : [];
  };

  let jiraIssues = await fetchJiraBatch(primaryJql);
  // If a specific fixVersion has no issues yet, fall back to capturing the project's live issues
  // so the release dashboard shows real site data rather than an empty screen.
  if (jiraIssues.length === 0 && projectKey && fixVersions.length > 0) {
    jiraIssues = await fetchJiraBatch(`project = "${projectKey}" ORDER BY updated DESC`);
  }

  for (const issue of jiraIssues) {
    const issueId = String(issue.id);
    const issueKey = issue.key || issueId;
    const summary = issue.fields?.summary || issueKey;
    const facts = extractJiraFacts(issue, settings);
    const itemDraft = {
      id: `jira:${issueId}`,
      source: 'jira',
      sourceId: issueId,
      title: summary,
      url: `/browse/${issueKey}`,
      releaseIds: [release.id],
      isSample: false,
      metadata: {
        ...facts,
        issueKey,
        projectKey: projectKey || issueKey.split('-')[0],
      },
    };
    const canonicalBody = {
      id: issueId,
      key: issueKey,
      summary,
      issueType: issue.fields?.issuetype?.name || null,
      status: issue.fields?.status?.name || null,
      priority: issue.fields?.priority?.name || null,
      resolution: issue.fields?.resolution?.name || null,
      labels: issue.fields?.labels || [],
      fixVersions: (issue.fields?.fixVersions || []).map((v) => v.name),
      updated: issue.fields?.updated || now,
    };

    await cap(adapter, async () => ({ i: itemDraft, b: canonicalBody }), 'jira', issueId, actor, now);
    const stored = await repo.getEvidenceById(`jira:${issueId}`);
    if (stored) capturedItems.push(stored);
    jiraCount += 1;
  }

  // 2. Fetch real Confluence pages (from configured spaces or recent site pages).
  try {
    const userApi = api.asUser();
    if (typeof userApi.requestConfluence !== 'function') {
      throw new Error('Confluence client unavailable in current runtime.');
    }
    const spaces = (settings?.scopeRules?.includeConfluenceSpaces || []).filter(Boolean);
    const cql = spaces.length > 0
      ? `type = page AND space in (${spaces.map((s) => `"${s}"`).join(', ')}) order by lastmodified desc`
      : 'type = page order by lastmodified desc';

    const confRes = await withRetry429(() =>
      userApi.requestConfluence(
        route`/wiki/rest/api/content/search?cql=${cql}&limit=20&expand=space,version,metadata.labels`
      )
    );

    if (confRes && confRes.ok) {
      const confData = await confRes.json();
      const pages = Array.isArray(confData?.results) ? confData.results : [];
      for (const page of pages) {
        const pageId = String(page.id);
        const title = page.title || `Page ${pageId}`;
        const spaceKey = page.space?.key || null;
        const labels = (page.metadata?.labels?.results || []).map((l) => l.name);
        const webui = page._links?.webui || `/pages/viewpage.action?pageId=${pageId}`;
        const url = webui.startsWith('/wiki') ? webui : `/wiki${webui}`;

        const itemDraft = {
          id: `confluence:${pageId}`,
          source: 'confluence',
          sourceId: pageId,
          title,
          url,
          releaseIds: [release.id],
          isSample: false,
          metadata: {
            spaceKey,
            pageVersion: page.version?.number || 1,
            labels,
            sourceUpdatedAt: page.version?.when || now,
          },
        };
        const canonicalBody = {
          id: pageId,
          title,
          spaceKey,
          version: page.version?.number || 1,
          updated: page.version?.when || now,
          labels,
        };

        await cap(adapter, async () => ({ i: itemDraft, b: canonicalBody }), 'confluence', pageId, actor, now);
        const stored = await repo.getEvidenceById(`confluence:${pageId}`);
        if (stored) capturedItems.push(stored);
        confluenceCount += 1;
      }
    }
  } catch (err) {
    // Confluence may not be installed on Jira-only test sites; log and continue cleanly.
    console.warn('Confluence live sync skipped:', err?.message || String(err));
  }

  // 3. Run M2's G1-G8 gap evaluation against the newly captured live evidence.
  const evaluateRelease = createGapService(repo);
  const gapSummary = await evaluateRelease(
    release,
    settings,
    { complete: true, processed: capturedItems.length, inaccessible: 0, mode: 'live-sync' },
    now,
    capturedItems
  );

  if (auditLogger) {
    await auditLogger.record({
      action: 'live_release_sync',
      actor,
      releaseId: release.id,
      details: { jiraCount, confluenceCount, totalCaptured: capturedItems.length },
    });
  }

  return {
    releaseId: release.id,
    version: release.version,
    jiraCount,
    confluenceCount,
    totalCaptured: capturedItems.length,
    gapSummary,
  };
}
