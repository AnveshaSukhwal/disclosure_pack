import React, { useEffect, useReducer, useRef, useState } from 'react';
import {
  generateBundle,
  getBundles,
  getReleaseSummary,
  getReleases,
  verifyBundle,
} from '../api';
import ErrorState from './ErrorState';
import LoadingState from './LoadingState';
import { releaseLabel } from '../releaseLabel'
const WIZARD_STEPS = [
  { key: 'select_release', label: '1. Select release' },
  { key: 'preview', label: '2. Preview' },
  { key: 'generating', label: '3. Generate' },
  { key: 'done', label: '4. Done & Verify' },
];

function createInitialState(initialVersion) {
  return {
    step: 'select_release',
    releases: [],
    selectedVersion: initialVersion || '2.4',
    previewSummary: null,
    loadingPreview: false,
    progressMessage: '',
    progressPercent: 0,
    bundle: null,
    verification: null,
    verifying: false,
    errorMessage: '',
    errorSource: null,
  };
}

function bundleWizardReducer(state, action) {
  switch (action.type) {
    case 'RELEASES_LOADED': {
      const releases = action.releases || [];
      const hasCurrent = releases.some(
        (rel) => rel.version === state.selectedVersion
      );
      return {
        ...state,
        releases,
        selectedVersion: hasCurrent
          ? state.selectedVersion
          : releases[0]
          ? releases[0].version
          : state.selectedVersion,
      };
    }

    case 'SELECT_VERSION':
      return {
        ...state,
        selectedVersion: action.version,
        previewSummary: null,
      };

    case 'PREVIEW_START':
      return {
        ...state,
        loadingPreview: true,
        errorMessage: '',
      };

    case 'PREVIEW_SUCCESS':
      return {
        ...state,
        loadingPreview: false,
        previewSummary: action.summary,
        step: 'preview',
        errorMessage: '',
        errorSource: null,
      };

    case 'PREVIEW_ERROR':
      return {
        ...state,
        loadingPreview: false,
        step: 'error',
        errorMessage: action.error,
        errorSource: 'preview',
      };

    case 'BACK_TO_SELECT':
      return {
        ...state,
        step: 'select_release',
        errorMessage: '',
        errorSource: null,
      };

    case 'GENERATE_START':
      return {
        ...state,
        step: 'generating',
        progressMessage: `Collecting verified evidence for ${releaseLabel(state.selectedVersion)}...`,
        progressPercent: 25,
        verification: null,
        errorMessage: '',
        errorSource: null,
      };

    case 'GENERATE_PROGRESS':
      if (state.step !== 'generating') {
        return state;
      }
      return {
        ...state,
        progressMessage: action.message,
        progressPercent: action.percent,
      };

    case 'GENERATE_SUCCESS':
      return {
        ...state,
        step: 'done',
        progressMessage: 'Bundle ready for verification.',
        progressPercent: 100,
        bundle: action.bundle,
        verification: null,
        errorMessage: '',
        errorSource: null,
      };

    case 'GENERATE_ERROR':
      return {
        ...state,
        step: 'error',
        progressMessage: '',
        progressPercent: 0,
        errorMessage: action.error,
        errorSource: 'generate',
      };

    case 'VERIFY_START':
      return {
        ...state,
        verifying: true,
        errorMessage: '',
      };

    case 'VERIFY_SUCCESS':
      return {
        ...state,
        verifying: false,
        verification: action.verification,
        errorMessage: '',
        errorSource: null,
      };

    case 'VERIFY_ERROR':
      return {
        ...state,
        verifying: false,
        step: 'error',
        errorMessage: action.error,
        errorSource: 'verify',
      };

    case 'BACK_FROM_ERROR': {
      let targetStep = 'select_release';
      if (state.errorSource === 'generate' && state.previewSummary) {
        targetStep = 'preview';
      } else if (state.errorSource === 'verify' && state.bundle) {
        targetStep = 'done';
      }
      return {
        ...state,
        step: targetStep,
        errorMessage: '',
        errorSource: null,
      };
    }

    case 'RESET_WIZARD':
      return {
        ...createInitialState(state.selectedVersion),
        releases: state.releases,
      };

    default:
      return state;
  }
}

function BundleWizard({ initialVersion, demoMode = false }) {
  const [state, dispatch] = useReducer(
    bundleWizardReducer,
    initialVersion,
    createInitialState
  );
  const [activeArtifact, setActiveArtifact] = useState(null);
  const [releasesLoading, setReleasesLoading] = useState(true);
  const [releasesError, setReleasesError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const mountedRef = useRef(true);
  const timersRef = useRef([]);
  const stepHeadingRef = useRef(null);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    setReleasesLoading(true);
    setReleasesError('');

    Promise.all([
      getReleases(),
      demoMode ? getBundles(initialVersion || '2.4') : Promise.resolve([]),
    ])
      .then(([list, bundleList]) => {
        if (!mountedRef.current) return;
        if (Array.isArray(list)) {
          dispatch({ type: 'RELEASES_LOADED', releases: list });
        }
        if (demoMode && Array.isArray(bundleList) && bundleList[0]) {
          dispatch({ type: 'GENERATE_SUCCESS', bundle: bundleList[0] });
        }
      })
      .catch(() => {
        if (mountedRef.current) {
          setReleasesError('Unable to load releases for bundle generation.');
        }
      })
      .finally(() => {
        if (mountedRef.current) {
          setReleasesLoading(false);
        }
      });

    return () => {
      mountedRef.current = false;
      timersRef.current.forEach((id) => clearTimeout(id));
      timersRef.current = [];
    };
  }, [reloadToken, demoMode, initialVersion]);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    if (stepHeadingRef.current && typeof stepHeadingRef.current.focus === 'function') {
      stepHeadingRef.current.focus();
    }
  }, [state.step]);

  const clearProgressTimers = () => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
  };

  const handleLoadPreview = async (event) => {
    if (event) event.preventDefault();
    if (state.loadingPreview || state.step === 'generating') return;

    dispatch({ type: 'PREVIEW_START' });
    try {
      const summary = await getReleaseSummary(state.selectedVersion);
      if (!mountedRef.current) return;
      if (!summary) {
        throw new Error('Release summary was not found in the evidence checked.');
      }
      dispatch({ type: 'PREVIEW_SUCCESS', summary });
    } catch (err) {
      if (!mountedRef.current) return;
      dispatch({
        type: 'PREVIEW_ERROR',
        error:
          (err && err.message) ||
          'Unable to load bundle preview for the selected release.',
      });
    }
  };

  const handleGenerate = async () => {
    if (state.step === 'generating') return;

    setActiveArtifact(null);
    clearProgressTimers();
    dispatch({ type: 'GENERATE_START' });

    const t1 = setTimeout(() => {
      if (mountedRef.current) {
        dispatch({
          type: 'GENERATE_PROGRESS',
          message: `Checking hashes and hold snapshots for ${releaseLabel(state.selectedVersion)}...`,
          percent: 60,
        });
      }
    }, 180);

    const t2 = setTimeout(() => {
      if (mountedRef.current) {
        dispatch({
          type: 'GENERATE_PROGRESS',
          message: 'Finalizing bundle manifest and index...',
          percent: 85,
        });
      }
    }, 360);

    timersRef.current = [t1, t2];

    try {
      const bundle = await generateBundle(state.selectedVersion);
      clearProgressTimers();
      if (!mountedRef.current) return;
      if (!bundle) {
        throw new Error('Bundle generation returned no output.');
      }
      dispatch({ type: 'GENERATE_SUCCESS', bundle });
    } catch (err) {
      clearProgressTimers();
      if (!mountedRef.current) return;
      dispatch({
        type: 'GENERATE_ERROR',
        error:
          (err && err.message) ||
          'Unable to generate the disclosure bundle.',
      });
    }
  };

  const handleVerify = async () => {
    if (!state.bundle || state.verifying) return;

    dispatch({ type: 'VERIFY_START' });
    try {
      const verification = await verifyBundle(state.bundle.id);
      if (!mountedRef.current) return;
      dispatch({ type: 'VERIFY_SUCCESS', verification });
    } catch (err) {
      if (!mountedRef.current) return;
      dispatch({
        type: 'VERIFY_ERROR',
        error:
          (err && err.message) ||
          'Unable to verify the generated disclosure bundle.',
      });
    }
  };

  const handleRetry = () => {
    if (state.errorSource === 'preview') {
      handleLoadPreview();
    } else if (state.errorSource === 'generate') {
      handleGenerate();
    } else if (state.errorSource === 'verify') {
      handleVerify();
    }
  };

  const gapsBySeverity =
    (state.previewSummary && state.previewSummary.gapsBySeverity) || {};
  const highGapsCount = gapsBySeverity.High || 0;
  const mediumGapsCount = gapsBySeverity.Medium || 0;
  const lowGapsCount = gapsBySeverity.Low || 0;

  const artifactContent =
    state.bundle && state.bundle.artifacts && activeArtifact
      ? state.bundle.artifacts[activeArtifact]
      : '';

  const artifactLabels = {
    manifest: 'Manifest (manifest.json)',
    evidenceIndex: 'Evidence index (evidence-index.json)',
    hashList: 'Hash list (hashes.sha256)',
  };

  const verificationItems =
    (state.verification && state.verification.items) || [];
  const passedCount = verificationItems.filter((item) => item.passed).length;
  const failedCount = verificationItems.length - passedCount;

  const formatVerificationDetail = (item) => {
    if (item.passed) {
      return item.detail || 'Sample hash matched bundle manifest.';
    }
    if (item.actualHash && item.actualHash !== 'Not found in the evidence checked') {
      return 'Hash does not match the recorded value.';
    }
    return item.detail || 'Cryptographic hash not found in the evidence checked.';
  };

  return (
    <main id="main-content" tabIndex={-1}>
      <h2>Disclosure bundle</h2>
      <p>Preview the evidence before generating a bundle for review.</p>

      <ol className="dp-wizard-steps" aria-label="Bundle generation steps">
        {WIZARD_STEPS.map((wizardStep) => {
          const isCurrent =
            state.step === wizardStep.key ||
            (state.step === 'error' &&
              ((state.errorSource === 'preview' &&
                wizardStep.key === 'select_release') ||
                (state.errorSource === 'generate' &&
                  wizardStep.key === 'preview') ||
                (state.errorSource === 'verify' && wizardStep.key === 'done')));

          return (
            <li
              key={wizardStep.key}
              className={`dp-wizard-step ${
                isCurrent ? 'dp-wizard-step--active' : ''
              }`}
              aria-current={isCurrent ? 'step' : undefined}
            >
              {wizardStep.label}
            </li>
          );
        })}
      </ol>

      {releasesError ? (
        <ErrorState
          title="Unable to load releases"
          message={releasesError}
          onRetry={() => setReloadToken((prev) => prev + 1)}
        />
      ) : releasesLoading && state.releases.length === 0 ? (
        <LoadingState label="Loading releases..." rows={3} />
      ) : state.step === 'select_release' && (
        <form onSubmit={handleLoadPreview} className="dp-stack">
          <h3 ref={stepHeadingRef} tabIndex={-1}>
            Select a release
          </h3>
          <div className="dp-field-group">
            <label htmlFor="bundle-release-select">
              <strong>Release</strong>
            </label>
            <select
              id="bundle-release-select"
              value={state.selectedVersion}
              onChange={(event) =>
                dispatch({ type: 'SELECT_VERSION', version: event.target.value })
              }
            >
              {state.releases.map((rel) => (
                <option key={rel.version} value={rel.version}>
                  {rel.label || `v${rel.version}`} — {rel.status}
                </option>
              ))}
            </select>
          </div>

          <div className="dp-form-actions">
            <button
              type="submit"
              className="dp-btn-primary"
              disabled={state.loadingPreview || state.releases.length === 0}
            >
              {state.loadingPreview ? 'Loading preview...' : 'Next'}
            </button>
          </div>
        </form>
      )}

      {state.step === 'preview' && state.previewSummary && (
        <div className="dp-stack">
          <h3 ref={stepHeadingRef} tabIndex={-1}>
            Preview — release {releaseLabel(state.previewSummary.version)}
          </h3>

          {highGapsCount > 0 && (
            <p className="dp-notice dp-notice--warning" role="alert">
              <strong>High-severity potential gaps open:</strong> {highGapsCount}{' '}
              open High-severity potential{' '}
              {highGapsCount === 1 ? 'gap' : 'gaps'} will be included in this
              bundle as potential gaps. You can still generate the bundle.
            </p>
          )}

          <div className="dp-card">
            <p>
              <strong>Evidence items:</strong>{' '}
              {state.previewSummary.totalEvidence}
            </p>
            <p>
              <strong>Open potential gaps:</strong>{' '}
              {state.previewSummary.openGaps} (High: {highGapsCount}, Medium:{' '}
              {mediumGapsCount}, Low: {lowGapsCount})
            </p>
            <p>
              <strong>Active holds:</strong> {state.previewSummary.activeHolds}
            </p>
          </div>

          <div className="dp-form-actions">
            <button
              type="button"
              className="dp-btn-primary"
              onClick={handleGenerate}
            >
              Generate bundle
            </button>
            <button
              type="button"
              className="dp-btn-secondary"
              onClick={() => dispatch({ type: 'BACK_TO_SELECT' })}
            >
              Back
            </button>
          </div>
        </div>
      )}

      {state.step === 'generating' && (
        <div className="dp-stack">
          <h3 ref={stepHeadingRef} tabIndex={-1}>
            Generating bundle for {releaseLabel(state.selectedVersion)}
          </h3>
          <div
            className="dp-progress-track"
            role="progressbar"
            aria-valuenow={state.progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="dp-progress-fill"
              style={{ width: `${state.progressPercent}%` }}
            />
          </div>
          <p role="status" aria-live="polite">
            {state.progressMessage}
          </p>
          <div className="dp-form-actions">
            <button type="button" className="dp-btn-primary" disabled>
              Generating...
            </button>
            <button type="button" className="dp-btn-secondary" disabled>
              Back
            </button>
          </div>
        </div>
      )}

      {state.step === 'done' && state.bundle && (
        <div className="dp-stack">
          <h3 ref={stepHeadingRef} tabIndex={-1}>
            Bundle generated — {state.bundle.id}
          </h3>

          <div className="dp-notice dp-notice--info" role="status" aria-live="polite">
            <strong>Bundle ready:</strong> {state.bundle.id} (v
            {state.bundle.release}) &middot; Generated:{' '}
            {state.bundle.generatedAt || 'Sample timestamp'} &middot; Items:{' '}
            {state.bundle.evidenceCount} &middot; Sample hash{' '}
            <code className="dp-code-inline">{state.bundle.bundleHash}</code>
          </div>

          <h4>Result links</h4>
          <div className="dp-artifact-links">
            {Object.entries(artifactLabels).map(([key, label]) => (
              <div key={key} className="dp-wizard-artifact-row">
                <a
                  href={`#bundle-${key}`}
                  className={`dp-btn-secondary ${
                    activeArtifact === key ? 'dp-btn-secondary--active' : ''
                  }`}
                  onClick={(event) => {
                    event.preventDefault();
                    setActiveArtifact((prev) => (prev === key ? null : key));
                  }}
                >
                  {label}
                </a>
              </div>
            ))}
          </div>

          {activeArtifact && (
            <section
              className="dp-card"
              aria-label={artifactLabels[activeArtifact]}
            >
              <div className="dp-drawer-header dp-drawer-header--inline">
                <h4>{artifactLabels[activeArtifact]}</h4>
                <button
                  type="button"
                  className="dp-btn-secondary"
                  onClick={() => setActiveArtifact(null)}
                >
                  Hide preview
                </button>
              </div>
              <pre className="dp-code-block">{artifactContent}</pre>
            </section>
          )}

          <div className="dp-form-actions">
            <button
              type="button"
              className="dp-btn-primary"
              disabled={state.verifying}
              onClick={handleVerify}
            >
              {state.verifying ? 'Verifying hashes...' : 'Verify'}
            </button>
            <button
              type="button"
              className="dp-btn-secondary"
              disabled={state.verifying}
              onClick={() => {
                setActiveArtifact(null);
                dispatch({ type: 'RESET_WIZARD' });
              }}
            >
              Start over
            </button>
          </div>

          {state.verification && (
            <section className="dp-mt-md" aria-label="Bundle verification results">
              <h4>Verification results</h4>
              <p
                className={`dp-notice ${
                  state.verification.verified
                    ? 'dp-notice--info'
                    : 'dp-notice--warning'
                }`}
                role="status"
                aria-live="polite"
              >
                <strong>
                  {state.verification.verified ? '✓ Passed:' : '✕ Failed:'}
                </strong>{' '}
                {passedCount} passed, {failedCount} failed out of{' '}
                {verificationItems.length} checked. {state.verification.note}
              </p>

              <table>
                <caption>Per-item hash verification results</caption>
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">Result</th>
                    <th scope="col">Hash</th>
                    <th scope="col">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {verificationItems.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.id}</strong> — {item.title}
                      </td>
                      <td>
                        <span
                          className={`dp-status ${
                            item.passed
                              ? 'dp-status--resolved'
                              : 'dp-status--missing'
                          }`}
                        >
                          <span aria-hidden="true">
                            {item.passed ? '✓ ' : '✕ '}
                          </span>
                          {item.passed ? 'Pass' : 'Fail'}
                        </span>
                      </td>
                      <td>
                        <code className="dp-code-inline">
                          {item.actualHash}
                        </code>
                      </td>
                      <td>{formatVerificationDetail(item)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}

      {state.step === 'error' && (
        <div className="dp-stack">
          <h3 ref={stepHeadingRef} tabIndex={-1}>
            Unable to complete bundle step
          </h3>
          <div className="dp-error" role="alert">
            <strong>Bundle operation failed:</strong> {state.errorMessage}
          </div>
          <div className="dp-form-actions">
            <button
              type="button"
              className="dp-btn-primary"
              onClick={handleRetry}
            >
              Retry
            </button>
            <button
              type="button"
              className="dp-btn-secondary"
              onClick={() => dispatch({ type: 'BACK_FROM_ERROR' })}
            >
              Back
            </button>
          </div>
        </div>
      )}

      <p className="dp-mt-md">
        <small>
          Sample bundle wizard only. Readiness tooling, not legal advice.
        </small>
      </p>
    </main>
  );
}

export default BundleWizard;
