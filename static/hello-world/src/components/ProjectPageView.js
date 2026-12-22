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
import BarChart from './BarChart';
import BundleWizard from './BundleWizard';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import EvidenceDrawer from './EvidenceDrawer';
import GapsView from './GapsView';
import HoldsView from './HoldsView';
import LoadingState from './LoadingState';
import OnboardingChecklist from './OnboardingChecklist';
import { releaseLabel } from '../releaseLabel';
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

function ProjectPageView({ demoMode = false }) {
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
      getHolds(selectedRelease),
      getBundles(selectedRelease),
    ])
      .then(([summaryData, evidenceData, settingsData, gapsData, holdsData, bundlesData]) => {
        if (!active) return;
        setReleaseSummary(summaryData);
        const safeEvidence = Array.isArray(evidenceData) ? evidenceData : [];
        setEvidenceItems(safeEvidence);

        const isSampleMode = Boolean(summaryData && summaryData.isSample);
        const hasLiveEvidence = !isSampleMode && safeEvidence.length > 0;
        const categoryMapping = (settingsData && settingsData.categoryMapping) || {};
        const hasMappings =
          !Boolean(settingsData && settingsData.isSample) &&
          Object.keys(categoryMapping.jiraIssueTypes || {}).length > 0 &&
          Object.keys(categoryMapping.confluenceLabels || {}).length > 0;
        const safeGaps = Array.isArray(gapsData) ? gapsData : [];
        const reviewedGaps =
          hasLiveEvidence &&
          (safeGaps.length === 0 ||
            safeGaps.some((gap) => gap.status === 'Acknowledged' || gap.status === 'Resolved'));
        const safeHolds = Array.isArray(holdsData) ? holdsData : [];
        const hasActiveHold = safeHolds.some((hold) => hold.status === 'Active');
        const safeBundles = Array.isArray(bundlesData) ? bundlesData : [];
        const hasGeneratedBundle = safeBundles.some(
          (bundle) =>
            !bundle.isSample &&
            bundle.status &&
            bundle.status.toLowerCase().includes('generated')
        );

        setOnboardingSteps([
          {
            id: 'connect-sources',
            title: 'Sync Jira & Confluence evidence',
            description: 'Capture live Jira issues and Confluence pages for this release.',
            completed: hasLiveEvidence,
            actionLabel: 'Review Evidence',
            targetScreen: 'Evidence',
          },
          {
            id: 'map-categories',
            title: 'Configure category mappings',
            description: 'Save Jira issue types and Confluence spaces in Disclosure Pack settings.',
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
          setError('Unable to load release data.');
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

  return (
    <div className="dp-shell">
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
            <LoadingState label="Loading release summary..." rows={4} />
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

{evidenceItems.some((item) => item.isSample) ? (
  <p>
    Some records for release {releaseLabel(selectedRelease)} are fictional demo data.
  </p>
) : (
  <p>
    Evidence records for release {releaseLabel(selectedRelease)}.
  </p>
)}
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
                Sample evidence records for release {releaseLabel(selectedRelease)}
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

                    {evidenceItems.some((item) => item.isSample) && (
            <p className="dp-mt-md">
              <small>
                Records marked as samples are fictional demo data.
              </small>
            </p>
          )}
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
    </div>
  );
}

export default ProjectPageView;
