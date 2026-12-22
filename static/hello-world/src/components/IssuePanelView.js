import React, { useCallback, useEffect, useState } from 'react';
import { getIssueEvidenceStatus, updateIssueClassification } from '../api';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import LoadingState from './LoadingState';
import { releaseLabel } from '../releaseLabel';
const CLASSIFICATION_OPTIONS = [
  'None',
  'Protected, pending counsel',
  'Trade secret — restricted',
  'Public / non-confidential',
];

const EVIDENCE_STATUS_LABELS = {
  hashed: 'Hashed',
  collected: 'Collected',
  missing: 'Missing',
};

function IssuePanelView({ context }) {
  const issueKey =
    (context &&
      context.extension &&
      context.extension.issue &&
      context.extension.issue.key) ||
    'MED-142';

  const [statusData, setStatusData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingClassification, setSavingClassification] = useState(false);
  const [error, setError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  const retryLoad = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setSaveMessage('');

    getIssueEvidenceStatus(issueKey)
      .then((data) => {
        if (active) {
          setStatusData(data);
        }
      })
      .catch(() => {
        if (active) {
          setError('Unable to load issue evidence status.');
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
  }, [issueKey, reloadToken]);

  const handleClassificationChange = async (event) => {
    if (!statusData) return;
    const nextClassification = event.target.value;
    const previousData = statusData;

    setError('');
    setSaveMessage('');
    setSavingClassification(true);
    setStatusData({ ...statusData, classification: nextClassification });

    try {
      const updated = await updateIssueClassification(
        issueKey,
        nextClassification
      );
      setStatusData(updated);
      setSaveMessage('Sample classification updated.');
    } catch (err) {
      setStatusData(previousData);
      setError(
        `Could not update classification; previous value restored. ${
          err && err.message ? err.message : ''
        }`.trim()
      );
    } finally {
      setSavingClassification(false);
    }
  };

  const statusKey =
    (statusData && statusData.status) ||
    (statusData && statusData.captured
      ? statusData.hash
        ? 'hashed'
        : 'collected'
      : 'missing');

  return (
    <div className="dp-shell dp-shell--compact">
      <header className="dp-header">
        <h1>Evidence status</h1>
        <p>Issue {issueKey}</p>
      </header>

      <main id="main-content" tabIndex={-1}>
        {loading && <LoadingState label="Loading sample evidence status..." rows={3} compact />}
        {error && !statusData && (
          <ErrorState
            title="Unable to load issue evidence status"
            message={error}
            onRetry={retryLoad}
          />
        )}
        {error && statusData && (
          <p className="dp-error" role="alert">
            {error}
          </p>
        )}
        {!loading && !error && !statusData && (
          <EmptyState
            title="No evidence record found"
            description="This issue was not found in the evidence checked."
            actionLabel="Retry"
            onAction={retryLoad}
          />
        )}
        {saveMessage && (
          <p className="dp-notice dp-notice--info" role="status" aria-live="polite">
            {saveMessage}
          </p>
        )}

        {statusData && !loading && (
          <div className="dp-stack">
            <div className="dp-field-row">
              <strong>Evidence status: </strong>
              <span className={`dp-status dp-status--${statusKey}`}>
                {EVIDENCE_STATUS_LABELS[statusKey] || 'Missing'}
              </span>
              <span className="dp-muted">
                {statusKey === 'hashed' &&
                  ` — Collected in release ${releaseLabel(statusData.release)} with recorded hash`}
                {statusKey === 'collected' &&
                  ` — Collected in release ${releaseLabel(statusData.release)}; hash pending`}
                {statusKey === 'missing' &&
                  ' — Not found in the evidence checked'}
              </span>
            </div>

            <p>
              <strong>Category:</strong> {statusData.category}
            </p>

            {statusData.hash && (
              <p>
                <strong>Sample hash:</strong>{' '}
                <code className="dp-code-inline">{statusData.hash}</code>
              </p>
            )}

            <div className="dp-controls">
              <label htmlFor="issue-classification">
                <strong>Trade-secret classification: </strong>
              </label>
              <select
                id="issue-classification"
                value={statusData.classification || 'None'}
                disabled={savingClassification}
                onChange={handleClassificationChange}
              >
                {CLASSIFICATION_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div
              className={
                statusData.holdActive
                  ? 'dp-notice dp-notice--info'
                  : 'dp-notice'
              }
            >
              <strong>Hold state:</strong>{' '}
              {statusData.holdActive
                ? `Active (${statusData.holdName || 'Snapshot hold'})`
                : 'No active hold'}{' '}
              — {statusData.holdNote}
            </div>

            <p>
              <strong>Open potential gaps:</strong> {statusData.openGapsCount}
            </p>
          </div>
        )}

        <p>
          <small>
            Sample issue status only. Potential gaps mean information was not
            found in the evidence checked.
          </small>
        </p>
      </main>
    </div>
  );
}

export default IssuePanelView;
