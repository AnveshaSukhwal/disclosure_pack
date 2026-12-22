import React, { useCallback, useEffect, useRef, useState } from 'react';
import WhyNowNote from './WhyNowNote';
import {
  getBundles,
  getEvidence,
  getGaps,
  getHolds,
  getReleaseSummary,
  getReleases,
  getSettings,
} from '../api';
import SyncPanel from '../SyncPanel';
import AdminPageView from './AdminPageView';
import BarChart from './BarChart';
import BundleWizard from './BundleWizard';
import ConfluenceBylineView from './ConfluenceBylineView';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import EvidenceDrawer from './EvidenceDrawer';
import GapsView from './GapsView';
import HoldsView from './HoldsView';
import IssuePanelView from './IssuePanelView';
import LoadingState from './LoadingState';
import OnboardingChecklist from './OnboardingChecklist';

const MODULE_VIEWS = [
  { key: 'projectPage', label: 'Project page' },
  { key: 'adminPage', label: 'Admin page' },
  { key: 'issuePanel', label: 'Issue panel' },
  { key: 'confluenceByline', label: 'Confluence byline' },
];

const SAMPLE_ISSUE_KEY = 'MED-142';
const SAMPLE_PAGE_ID = 'DOC-01';
const SAMPLE_SPACE_KEY = 'ENG';

const screens = ['Dashboard', 'Evidence', 'Gaps', 'Holds', 'Bundle'];

const GAP_SEVERITY_COLORS = {
  High: '#ca3521',
  Medium: '#e56910',
  Low: '#0c66e4',
};

function getInitialScreen() {
  if (typeof window === 'undefined' || !window.location || !window.location.search) {
    return 'Dashboard';
  }
  const paramScreen = new URLSearchParams(window.location.search).get('screen');
  if (paramScreen && screens.includes(paramScreen)) {
    return paramScreen;
  }
  return 'Dashboard';
}

function ProjectPageView({ context, demoMode = false }) {
  const [activeModuleView, setActiveModuleView] = useState('projectPage');
  const [activeScreen, setActiveScreen] = useState(getInitialScreen);
  const [releases, setReleases] = useState([]);
  const [selectedRelease, setSelectedRelease] = useState('2.4');
  const [releaseSummary, setReleaseSummary] = useState(null);
  const [evidenceItems, setEvidenceItems] = useState([]);
  const [sourceFilter, setSourceFilter] = useState('All');
  const [selectedEvidenceId, setSelectedEvidenceId] = useState(null);
  const [onboardingSteps, setOnboardingSteps] = useState([]);
  const [checklistDismissed, setChecklistDismissed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const lastTriggerRef = useRef(null);

  const refreshAll = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let active = true;
    getReleases()
      .then((list) => {
        if (!active) return;
        const safeList = Array.isArray(list) ? list : [];
        setReleases(safeList);
        if (safeList.length > 0) {
          setSelectedRelease((prev) =>
            safeList.some((r) => r.version === prev) ? prev : safeList[0].version
          );
        }
      })
      .catch(() => {
        if (active) {
          setError('Unable to load release list.');
        }
      });

    return () => {
      active = false;
    };
  }, [reloadToken]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    Promise.all([
      getReleaseSummary(selectedRelease),
      getEvidence(selectedRelease, { source: sourceFilter }),
      getSettings(),
      getGaps(selectedRelease),
      getHolds(),
      getBundles(selectedRelease),
    ])
      .then(([summaryData, evidenceData, settingsData, gapsData, holdsData, bundlesData]) => {
        if (!active) return;
        setReleaseSummary(summaryData);
        const safeEvidence = Array.isArray(evidenceData) ? evidenceData : [];
        setEvidenceItems(safeEvidence);

        const scopeRules = (settingsData && settingsData.scopeRules) || {};
        const hasSources =
          (scopeRules.includeJiraProjects || []).length > 0 ||
          (scopeRules.includeConfluenceSpaces || []).length > 0 ||
          (scopeRules.includeBitbucketRepos || []).length > 0;
        const categoryMapping = (settingsData && settingsData.categoryMapping) || {};
        const hasMappings =
          Object.keys(categoryMapping.jiraIssueTypes || {}).length > 0 &&
          Object.keys(categoryMapping.confluenceLabels || {}).length > 0;
        const safeGaps = Array.isArray(gapsData) ? gapsData : [];
        const reviewedGaps =
          safeGaps.length === 0 ||
          safeGaps.some((gap) => gap.status === 'Acknowledged' || gap.status === 'Resolved');
        const safeHolds = Array.isArray(holdsData) ? holdsData : [];
        const hasActiveHold = safeHolds.some((hold) => hold.status === 'Active');
        const safeBundles = Array.isArray(bundlesData) ? bundlesData : [];
        const hasGeneratedBundle = safeBundles.some(
          (bundle) => bundle.status && bundle.status.toLowerCase().includes('generated')
        );

        setOnboardingSteps([
          {
            id: 'connect-sources',
            title: 'Connect evidence sources',
            description: 'Jira, Confluence, and Bitbucket scopes configured.',
            completed: hasSources,
            actionLabel: 'Review Evidence',
            targetScreen: 'Evidence',
          },
          {
            id: 'map-categories',
            title: 'Map categories and rules',
            description: 'Issue types and Confluence labels mapped to evidence categories.',
            completed: hasMappings,
          },
          {
            id: 'review-gaps',
            title: 'Review potential gaps',
            description: 'Acknowledge or resolve potential gaps flagged for this release.',
            completed: reviewedGaps,
            actionLabel: 'Open Gaps',
            targetScreen: 'Gaps',
          },
          {
            id: 'create-hold',
            title: 'Create a snapshot hold',
            description: 'Preserve a point-in-time snapshot for legal review.',
            completed: hasActiveHold,
            actionLabel: 'Open Holds',
            targetScreen: 'Holds',
          },
          {
            id: 'generate-bundle',
            title: 'Generate a disclosure bundle',
            description: 'Build and verify a release disclosure bundle.',
            completed: hasGeneratedBundle,
            actionLabel: 'Open Bundle',
            targetScreen: 'Bundle',
          },
        ]);
      })
      .catch(() => {
        if (active) {
          setError('Unable to load sample release data.');
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [selectedRelease, sourceFilter, reloadToken]);

  const handleOpenDetails = useCallback((itemId, buttonElement) => {
    lastTriggerRef.current = buttonElement;
    setSelectedEvidenceId(itemId);
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setSelectedEvidenceId(null);
  }, []);

  const evidenceChartItems = releaseSummary
    ? Object.entries(releaseSummary.evidenceByCategory || {}).map(
        ([label, value]) => ({
          label,
          value,
          color: '#0c66e4',
        })
      )
    : [];

  const gapChartItems = releaseSummary
    ? Object.entries(releaseSummary.gapsBySeverity || {}).map(
        ([label, value]) => ({
          label,
          value,
          color: GAP_SEVERITY_COLORS[label] || '#0c66e4',
        })
      )
    : [];

  const realIssueKey =
    context &&
    context.extension &&
    context.extension.issue &&
    context.extension.issue.key;

  const issuePreviewContext = {
    ...(context || {}),
    extension: {
      ...((context && context.extension) || {}),
      type: 'jira:issuePanel',
      issue: {
        ...((context && context.extension && context.extension.issue) || {}),
        key: realIssueKey || SAMPLE_ISSUE_KEY,
      },
    },
  };

  const bylinePreviewContext = {
    ...(context || {}),
    extension: {
      ...((context && context.extension) || {}),
      type: 'confluence:contentBylineItem',
      content: { id: SAMPLE_PAGE_ID, type: 'page' },
      space: { key: SAMPLE_SPACE_KEY },
    },
  };

  return (
    <div className="dp-shell">
      <div className="dp-view-bar" role="region" aria-label="Module view switcher">
        <span className="dp-view-bar-label">View</span>
        <div className="dp-view-bar-actions">
          {MODULE_VIEWS.map((viewOption) => (
            <button
              key={viewOption.key}
              type="button"
              className="dp-view-bar-btn"
              onClick={() => setActiveModuleView(viewOption.key)}
              aria-current={activeModuleView === viewOption.key ? 'page' : undefined}
            >
              {viewOption.label}
            </button>
          ))}
        </div>
      </div>

      {activeModuleView !== 'projectPage' && (
        <p className="dp-preview-note">
          <small>
            Preview: in Jira this appears on a work item / admin settings / Confluence page.
          </small>
        </p>
      )}

      {activeModuleView === 'adminPage' && <AdminPageView context={context} />}

      {activeModuleView === 'issuePanel' && (
        <IssuePanelView context={issuePreviewContext} />
      )}

      {activeModuleView === 'confluenceByline' && (
        <ConfluenceBylineView context={bylinePreviewContext} />
      )}

      {activeModuleView === 'projectPage' && (
        <>
          <header className="dp-header">
            <h1>Disclosure Pack</h1>
            <p>Evidence readiness for product releases</p>
          </header>

          <nav aria-label="Disclosure Pack sections">
            {screens.map((screen) => (
              <button
                key={screen}
                type="button"
                onClick={() => setActiveScreen(screen)}
                aria-current={activeScreen === screen ? 'page' : undefined}
              >
                {screen}
              </button>
            ))}
          </nav>

      {activeScreen === 'Dashboard' && (
        <main id="main-content" tabIndex={-1}>
          <h2>Release overview</h2>
          <WhyNowNote />
          <SyncPanel version={selectedRelease} onDone={refreshAll} />

{/* Release selector yahan pehle se hoga */}
          <div className="dp-controls">
            <label htmlFor="release-select">
              <strong>Release: </strong>
            </label>
            <select
              id="release-select"
              value={selectedRelease}
              onChange={(event) => {
                setSelectedEvidenceId(null);
                setSelectedRelease(event.target.value);
              }}
            >
              {releases.map((release) => (
                <option key={release.version} value={release.version}>
                  {release.label || `v${release.version}`} — {release.status}
                </option>
              ))}
            </select>
          </div>

          {error ? (
            <ErrorState
              title="Unable to load release overview"
              message={error}
              onRetry={refreshAll}
            />
          ) : loading && !releaseSummary ? (
            <LoadingState label="Loading sample release summary..." rows={4} />
          ) : releaseSummary ? (
            <>
              <OnboardingChecklist
                steps={onboardingSteps}
                dismissed={checklistDismissed}
                onDismiss={() => setChecklistDismissed(true)}
                onReopen={() => setChecklistDismissed(false)}
                onNavigate={(screen) => setActiveScreen(screen)}
              />

              {releaseSummary.activeHolds > 0 ? (
                <p className="dp-notice dp-notice--info">
                  <strong>Snapshot hold active.</strong> A hold preserves a
                  snapshot but does not prevent deletion of the original issue.
                </p>
              ) : (
                <p className="dp-notice">No active holds for this release.</p>
              )}

              <div className="dp-charts-grid">
                <BarChart
                  title="Evidence by category"
                  items={evidenceChartItems}
                />
                <BarChart
                  title="Open gaps by severity"
                  items={gapChartItems}
                />
              </div>
            </>
          ) : (
            <EmptyState
              title="Release summary not found"
              description="Release summary was not found in the evidence checked."
              actionLabel="Reload releases"
              onAction={refreshAll}
            />
          )}
        </main>
      )}

      {activeScreen === 'Evidence' && (
        <main id="main-content" tabIndex={-1}>
          <h2>Evidence</h2>
          <p>Sample records for release v{selectedRelease}.</p>

          <div className="dp-controls">
            <label htmlFor="source-filter">Filter by source: </label>
            <select
              id="source-filter"
              value={sourceFilter}
              onChange={(event) => setSourceFilter(event.target.value)}
            >
              <option value="All">All sources</option>
              <option value="Jira">Jira</option>
              <option value="Confluence">Confluence</option>
              <option value="Bitbucket">Bitbucket</option>
            </select>
          </div>

          {error ? (
            <ErrorState
              title="Unable to load evidence"
              message={error}
              onRetry={refreshAll}
            />
          ) : loading ? (
            <LoadingState label="Loading sample evidence..." rows={5} />
          ) : evidenceItems.length === 0 ? (
            <EmptyState
              title="No sample evidence matches this filter"
              description="Try switching the source filter back to All sources."
              actionLabel="Show all sources"
              onAction={() => setSourceFilter('All')}
            />
          ) : (
            <table>
              <caption>
                Sample evidence records for release v{selectedRelease}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Title</th>
                  <th scope="col">Source</th>
                  <th scope="col">Category</th>
                  <th scope="col">Classification</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {evidenceItems.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.id}</strong> — {item.title}
                    </td>
                    <td>
                      <span className="dp-badge dp-badge--neutral">
                        {item.source}
                      </span>
                    </td>
                    <td>{item.category}</td>
                    <td>
                      <span className="dp-badge dp-badge--classification">
                        {item.classification}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="dp-btn-secondary"
                        onClick={(event) =>
                          handleOpenDetails(item.id, event.currentTarget)
                        }
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <p className="dp-mt-md">
            <small>All records, hashes and history shown are fictional.</small>
          </p>
        </main>
      )}

      {activeScreen === 'Gaps' && (
        <GapsView
          version={selectedRelease}
          onInspectEvidence={handleOpenDetails}
          onSummaryRefresh={refreshAll}
        />
      )}

      {activeScreen === 'Holds' && (
        <HoldsView
          defaultRelease={selectedRelease}
          onSummaryRefresh={refreshAll}
        />
      )}

      {activeScreen === 'Bundle' && (
        <BundleWizard initialVersion={selectedRelease} demoMode={demoMode} />
      )}

          <EvidenceDrawer
            evidenceId={selectedEvidenceId}
            onClose={handleCloseDrawer}
            returnFocusRef={lastTriggerRef}
          />
        </>
      )}
    </div>
  );
}

export default ProjectPageView;
