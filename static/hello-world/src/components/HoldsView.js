import React, { useCallback, useEffect, useState } from 'react';
import { createHold, getHolds, getReleases, releaseHold } from '../api';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import LoadingState from './LoadingState';

function HoldsView({ defaultRelease, onSummaryRefresh }) {
  const [holds, setHolds] = useState([]);
  const [releases, setReleases] = useState([]);
  const [nameInput, setNameInput] = useState('');
  const [releaseScope, setReleaseScope] = useState(defaultRelease || '2.4');
  const [reasonInput, setReasonInput] = useState('');
  const [formErrors, setFormErrors] = useState({});
  const [creating, setCreating] = useState(false);
  const [confirmReleaseId, setConfirmReleaseId] = useState(null);
  const [releaseReason, setReleaseReason] = useState('');
  const [releasingId, setReleasingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  const retryLoad = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');

    Promise.all([getHolds(), getReleases()])
      .then(([holdsData, releasesData]) => {
        if (!active) return;
        const safeHolds = Array.isArray(holdsData) ? holdsData : [];
        const safeReleases = Array.isArray(releasesData) ? releasesData : [];
        setHolds(safeHolds);
        setReleases(safeReleases);
        if (safeReleases.length > 0) {
          setReleaseScope((prev) =>
            safeReleases.some((r) => r.version === prev)
              ? prev
              : safeReleases[0].version
          );
        }
      })
      .catch(() => {
        if (active) {
          setLoadError('Unable to load legal holds.');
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
  }, [reloadToken]);

  const validateCreateForm = () => {
    const errors = {};
    if (!nameInput.trim()) {
      errors.name = 'Hold name is required.';
    }
    if (!releaseScope) {
      errors.release = 'Select a release scope.';
    }
    if (reasonInput.trim().length < 10) {
      errors.reason = 'Reason must be at least 10 characters.';
    }
    return errors;
  };

  const handleCreateHold = async (event) => {
    event.preventDefault();
    if (creating) return;

    const validationErrors = validateCreateForm();
    setFormErrors(validationErrors);
    setActionError('');
    setActionNotice('');

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setCreating(true);
    try {
      const created = await createHold({
        name: nameInput.trim(),
        release: releaseScope,
        reason: reasonInput.trim(),
      });
      setHolds((prev) => [created, ...prev]);
      setNameInput('');
      setReasonInput('');
      setFormErrors({});
      setActionNotice(`Hold "${created.name}" created.`);
      if (onSummaryRefresh) {
        onSummaryRefresh();
      }
    } catch (err) {
      setActionError(
        `Could not create hold. ${err && err.message ? err.message : ''}`.trim()
      );
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmRelease = async (hold) => {
    if (releasingId) return;
    setReleasingId(hold.id);
    setActionError('');
    setActionNotice('');

    try {
      const updated = await releaseHold(hold.id, releaseReason.trim());
      setHolds((prev) =>
        prev.map((item) => (item.id === hold.id ? updated : item))
      );
      setConfirmReleaseId(null);
      setActionNotice(`Hold "${hold.name}" released.`);
      if (onSummaryRefresh) {
        onSummaryRefresh();
      }
    } catch (err) {
      setActionError(
        `Could not release hold "${hold.name}". ${
          err && err.message ? err.message : ''
        }`.trim()
      );
    } finally {
      setReleasingId(null);
    }
  };

  const activeHoldCount = holds.filter((hold) => hold.status === 'Active').length;

  return (
    <main id="main-content" tabIndex={-1}>
      <h2>Legal holds</h2>

      {activeHoldCount > 0 ? (
        <p className="dp-notice dp-notice--info">
          <strong>Snapshot hold active.</strong> A hold preserves a snapshot but
          does not prevent deletion of the original issue.
        </p>
      ) : (
        <p className="dp-notice">No active holds.</p>
      )}

      {loadError ? (
        <ErrorState
          title="Unable to load legal holds"
          message={loadError}
          onRetry={retryLoad}
        />
      ) : null}
      {actionError && (
        <p className="dp-error" role="alert">
          {actionError}
        </p>
      )}
      {actionNotice && (
        <p className="dp-notice dp-notice--info" role="status" aria-live="polite">
          {actionNotice}
        </p>
      )}

      <section className="dp-form-section dp-mt-md">
        <h3>Create hold</h3>
        <p className="dp-muted">
          A hold preserves a snapshot and does not prevent deletion of the
          original issue.
        </p>

        <form onSubmit={handleCreateHold} noValidate className="dp-inline-form">
          <div className="dp-field-group">
            <label htmlFor="hold-name">
              <strong>Hold name</strong>
            </label>
            <input
              id="hold-name"
              type="text"
              value={nameInput}
              aria-invalid={Boolean(formErrors.name)}
              onChange={(event) => {
                setNameInput(event.target.value);
                if (formErrors.name) {
                  setFormErrors((prev) => ({ ...prev, name: undefined }));
                }
              }}
            />
            {formErrors.name && (
              <p className="dp-field-error" role="alert">
                {formErrors.name}
              </p>
            )}
          </div>

          <div className="dp-field-group">
            <label htmlFor="hold-scope">
              <strong>Scope (release)</strong>
            </label>
            <select
              id="hold-scope"
              value={releaseScope}
              aria-invalid={Boolean(formErrors.release)}
              onChange={(event) => {
                setReleaseScope(event.target.value);
                if (formErrors.release) {
                  setFormErrors((prev) => ({ ...prev, release: undefined }));
                }
              }}
            >
              {releases.map((rel) => (
                <option key={rel.version} value={rel.version}>
                  Release {rel.label || `v${rel.version}`}
                </option>
              ))}
            </select>
            {formErrors.release && (
              <p className="dp-field-error" role="alert">
                {formErrors.release}
              </p>
            )}
          </div>

          <div className="dp-field-group">
            <label htmlFor="hold-reason">
              <strong>Reason (minimum 10 characters)</strong>
            </label>
            <textarea
              id="hold-reason"
              rows={2}
              value={reasonInput}
              aria-invalid={Boolean(formErrors.reason)}
              onChange={(event) => {
                setReasonInput(event.target.value);
                if (formErrors.reason) {
                  setFormErrors((prev) => ({ ...prev, reason: undefined }));
                }
              }}
            />
            <div className="dp-field-hint">
              {reasonInput.trim().length}/10 minimum characters
            </div>
            {formErrors.reason && (
              <p className="dp-field-error" role="alert">
                {formErrors.reason}
              </p>
            )}
          </div>

          <div className="dp-form-actions">
            <button
              type="submit"
              className="dp-btn-primary"
              disabled={creating || loading}
            >
              {creating ? 'Creating hold...' : 'Create hold'}
            </button>
          </div>
        </form>
      </section>

      <section className="dp-mt-md">
        <h3>Configured holds</h3>

        {loading ? (
          <LoadingState label="Loading holds..." rows={3} />
        ) : holds.length === 0 ? (
          <EmptyState
            title="No holds configured"
            description="Create a snapshot hold above to preserve release evidence."
          />
        ) : (
          <table>
            <caption>Configured legal holds</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Scope</th>
                <th scope="col">Status</th>
                <th scope="col">Created</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {holds.map((hold) => {
                const isConfirming = confirmReleaseId === hold.id;
                const isActive = hold.status === 'Active';

                return (
                  <React.Fragment key={hold.id}>
                    <tr>
                      <td>
                        <strong>{hold.name}</strong>
                        {hold.reason && (
                          <div className="dp-field-hint">{hold.reason}</div>
                        )}
                                                {typeof hold.snapshotCount === 'number' && (
                          <div className="dp-field-hint">
                            Snapshots preserved: {hold.snapshotCount}
                          </div>
                        )}
                        {Array.isArray(hold.deletionAlerts) &&
                          hold.deletionAlerts.length > 0 && (
                            <ul className="dp-field-hint">
                              {hold.deletionAlerts.map((alert) => (
                                <li key={`${alert.evidenceId}-${alert.detectedAt}`}>
                                  <span aria-hidden="true">▲ </span>
                                  Source item {alert.sourceId} deleted on{' '}
                                  {String(alert.detectedAt).slice(0, 10)};
                                  last snapshot kept.
                                </li>
                              ))}
                            </ul>
                          )}
                      </td>
                      <td>
                        <div>{hold.scope}</div>
                        <div className="dp-field-hint">
                          {hold.scopeType === 'query' ? 'Query' : 'Release'}
                        </div>
                      </td>
                      <td>
                        <span
                          className={`dp-status ${
                            isActive ? 'dp-status--open' : 'dp-status--resolved'
                          }`}
                        >
                          {hold.status}
                        </span>
                      </td>
                      <td>
                        <div>{hold.createdAt}</div>
                        {hold.releasedAt && (
                          <div className="dp-field-hint">
                            Released {hold.releasedAt}
                          </div>
                        )}
                      </td>
                      <td>
                        {isActive ? (
                          <button
                            type="button"
                            className="dp-btn-secondary"
                            disabled={releasingId === hold.id}
                            onClick={() => { setReleaseReason(''); setConfirmReleaseId(hold.id); }}
                          >
                            Release hold
                          </button>
                        ) : (
                          <span className="dp-muted">Released</span>
                        )}
                      </td>
                    </tr>

                    {isConfirming && (
                      <tr className="dp-detail-row">
                        <td colSpan={5}>
                          <div
                            className="dp-confirm-box"
                            role="region"
                            aria-label={`Confirm releasing hold ${hold.name}`}
                          >
                            <p>
                              <strong>Release hold &ldquo;{hold.name}&rdquo;?</strong>{' '}
                              Releasing stops future snapshot retention for this
                              scope while keeping existing captured snapshots.
                            </p>
                            <label>Reason for releasing this hold
                              <input value={releaseReason} onChange={event => setReleaseReason(event.target.value)} required />
                            </label>
                            <div className="dp-form-actions">
                              <button
                                type="button"
                                className="dp-btn-danger"
                                disabled={releasingId === hold.id || !releaseReason.trim()}
                                onClick={() => handleConfirmRelease(hold)}
                              >
                                {releasingId === hold.id
                                  ? 'Releasing...'
                                  : 'Confirm release hold'}
                              </button>
                              <button
                                type="button"
                                className="dp-btn-secondary"
                                disabled={releasingId === hold.id}
                                onClick={() => setConfirmReleaseId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <p className="dp-mt-md">
        <small>
          A hold preserves a snapshot and does not prevent
          deletion of the original issue.
        </small>
      </p>
    </main>
  );
}

export default HoldsView;
