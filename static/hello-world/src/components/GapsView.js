import React, { useCallback, useEffect, useState } from 'react';
import {
  acknowledgeGap,
  getEvidence,
  getGaps,
  openProductPath,
  resolveGap,
} from '../api';
import { GAP_RULE_LABELS } from '../contractConstants';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import LoadingState from './LoadingState';
import { releaseLabel } from '../releaseLabel';
const SEVERITY_OPTIONS = ['All', 'High', 'Medium', 'Low'];
const STATUS_OPTIONS = ['All', 'Open', 'Acknowledged', 'Resolved'];

const SEVERITY_ICONS = {
  High: '▲ ',
  Medium: '● ',
  Low: '▼ ',
};

function GapsView({ version, onInspectEvidence, onSummaryRefresh }) {
  const [gaps, setGaps] = useState([]);
  const [evidenceOptions, setEvidenceOptions] = useState([]);
  const [severityFilter, setSeverityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [expandedGapIds, setExpandedGapIds] = useState({});
  const [activeAction, setActiveAction] = useState(null); // { id, type: 'acknowledge' | 'resolve' }
  const [reasonInput, setReasonInput] = useState('');
  const [resolutionNoteInput, setResolutionNoteInput] = useState('');
  const [selectedEvidenceId, setSelectedEvidenceId] = useState('');
  const [formError, setFormError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [submittingId, setSubmittingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  const retryLoad = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    setActiveAction(null);
    setActionError('');
    setActionNotice('');

    Promise.all([getGaps(version), getEvidence(version, { source: 'All' })])
      .then(([gapList, evidenceList]) => {
        if (!active) return;
        setGaps(Array.isArray(gapList) ? gapList : []);
        const safeEvidence = Array.isArray(evidenceList) ? evidenceList : [];
        setEvidenceOptions(safeEvidence);
      })
      .catch(() => {
        if (active) {
          setLoadError('Unable to load potential gaps for this release.');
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
  }, [version, reloadToken]);

  const toggleRationale = (gapId) => {
    setExpandedGapIds((prev) => ({
      ...prev,
      [gapId]: !prev[gapId],
    }));
  };

  const openAcknowledgeForm = (gap) => {
    setActiveAction({ id: gap.id, type: 'acknowledge' });
    setReasonInput(gap.acknowledgeReason || '');
    setFormError('');
    setActionError('');
    setActionNotice('');
  };

  const openResolveForm = (gap) => {
    setActiveAction({ id: gap.id, type: 'resolve' });
    setResolutionNoteInput(gap.resolutionNote || '');
    const defaultEvidence =
      gap.resolvedEvidenceId ||
      gap.relatedEvidenceId ||
      (evidenceOptions[0] ? evidenceOptions[0].id : '');
    setSelectedEvidenceId(defaultEvidence);
    setFormError('');
    setActionError('');
    setActionNotice('');
  };

  const closeActionForm = () => {
    setActiveAction(null);
    setFormError('');
  };

  const handleAcknowledgeSubmit = async (event, gap) => {
    event.preventDefault();
    const trimmed = reasonInput.trim();
    if (trimmed.length < 10) {
      setFormError('Enter an acknowledgement reason of at least 10 characters.');
      return;
    }

    const previousGaps = gaps;
    setFormError('');
    setActionError('');
    setActionNotice('');
    setSubmittingId(gap.id);

    const optimisticGaps = gaps.map((item) =>
      item.id === gap.id
        ? { ...item, status: 'Acknowledged', acknowledgeReason: trimmed }
        : item
    );
    setGaps(optimisticGaps);
    setActiveAction(null);

    try {
      const updated = await acknowledgeGap(gap.id, trimmed);
      if (!updated) {
        throw new Error('Gap update returned no data.');
      }
      setGaps((current) =>
        current.map((item) => (item.id === gap.id ? updated : item))
      );
      setActionNotice(`Potential gap ${gap.id} acknowledged.`);
      if (onSummaryRefresh) {
        onSummaryRefresh();
      }
    } catch (err) {
      setGaps(previousGaps);
      setActionError(
        `Could not acknowledge ${gap.id}; changes were rolled back. ${
          err && err.message ? err.message : ''
        }`.trim()
      );
    } finally {
      setSubmittingId(null);
    }
  };

  const handleResolveSubmit = async (event, gap) => {
    event.preventDefault();
    const trimmedNote = resolutionNoteInput.trim();
    if (!trimmedNote) {
      setFormError('Enter a resolution note.');
      return;
    }
    if (!selectedEvidenceId) {
      setFormError('Select an evidence record to link.');
      return;
    }

    const previousGaps = gaps;
    setFormError('');
    setActionError('');
    setActionNotice('');
    setSubmittingId(gap.id);

    const optimisticGaps = gaps.map((item) =>
      item.id === gap.id
        ? {
            ...item,
            status: 'Resolved',
            resolutionNote: trimmedNote,
            resolvedEvidenceId: selectedEvidenceId,
            relatedEvidenceId: selectedEvidenceId,
            relatedEvidenceLabel: selectedEvidenceId,
          }
        : item
    );
    setGaps(optimisticGaps);
    setActiveAction(null);

    try {
      const updated = await resolveGap(gap.id, trimmedNote, selectedEvidenceId);
      if (!updated) {
        throw new Error('Gap resolution returned no data.');
      }
      setGaps((current) =>
        current.map((item) => (item.id === gap.id ? updated : item))
      );
      setActionNotice(
        `Potential gap ${gap.id} resolved and linked to ${selectedEvidenceId}.`
      );
      if (onSummaryRefresh) {
        onSummaryRefresh();
      }
    } catch (err) {
      setGaps(previousGaps);
      setActionError(
        `Could not resolve ${gap.id}; changes were rolled back. ${
          err && err.message ? err.message : ''
        }`.trim()
      );
    } finally {
      setSubmittingId(null);
    }
  };

  const handleOpenIssueLink = async (gap) => {
    if (!gap.relatedIssueUrl) return;
    try {
      const result = await openProductPath(gap.relatedIssueUrl);
      if (result && result.openedInDevMode) {
        setActionNotice(
          `Dev mode preview: Jira issue link targets ${result.openedInDevMode}.`
        );
      }
    } catch {
      setActionError(`Unable to open issue ${gap.relatedIssueKey}.`);
    }
  };

  const visibleGaps = gaps.filter((gap) => {
    const matchesSeverity =
      severityFilter === 'All' || gap.severity === severityFilter;
    const matchesStatus = statusFilter === 'All' || gap.status === statusFilter;
    return matchesSeverity && matchesStatus;
  });

  const evidenceIdSet = new Set(evidenceOptions.map((item) => item.id));

  return (
    <main id="main-content" tabIndex={-1}>
      <h2>Evidence gaps</h2>
      <p>Review potential gaps in the evidence collected for release {releaseLabel(version)}</p>

      <div className="dp-controls dp-controls--row">
        <div>
          <label htmlFor="gap-severity-filter">Severity: </label>
          <select
            id="gap-severity-filter"
            value={severityFilter}
            onChange={(event) => setSeverityFilter(event.target.value)}
          >
            {SEVERITY_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 'All' ? 'All severities' : opt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="gap-status-filter">Status: </label>
          <select
            id="gap-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 'All' ? 'All statuses' : opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loadError && (
        <p className="dp-error" role="alert">
          {loadError}
        </p>
      )}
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

      {loadError ? (
        <ErrorState
          title="Unable to load potential gaps"
          message={loadError}
          onRetry={retryLoad}
        />
      ) : loading ? (
        <LoadingState label="Loading potential gaps..." rows={4} />
      ) : visibleGaps.length === 0 ? (
        <EmptyState
          title="No potential gaps match these filters"
          description="No potential gaps were found in the evidence checked for the selected severity and status filters."
          actionLabel="Reset filters"
          onAction={() => {
            setSeverityFilter('All');
            setStatusFilter('All');
          }}
        />
      ) : (
        <table>
          <caption>Potential evidence gaps for release {releaseLabel(version)}</caption>
          <thead>
            <tr>
              <th scope="col">Severity</th>
              <th scope="col">Potential gap</th>
              <th scope="col">Related issue</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visibleGaps.map((gap) => {
              const isExpanded = Boolean(expandedGapIds[gap.id]);
              const isEditingAck =
                activeAction &&
                activeAction.id === gap.id &&
                activeAction.type === 'acknowledge';
              const isEditingResolve =
                activeAction &&
                activeAction.id === gap.id &&
                activeAction.type === 'resolve';
              const linkedEvidenceId =
                gap.resolvedEvidenceId || gap.relatedEvidenceId;
              const canInspectLinkedEvidence =
                linkedEvidenceId && evidenceIdSet.has(linkedEvidenceId);

              return (
                <React.Fragment key={gap.id}>
                  <tr>
                    <td>
                      <span
                        className={`dp-badge dp-badge--${gap.severity.toLowerCase()}`}
                      >
                        <span aria-hidden="true">
                          {SEVERITY_ICONS[gap.severity] || ''}
                        </span>
                        {gap.severity}
                      </span>
                    </td>
                    <td>
                      <div>{gap.title}</div>
                        {gap.ruleId && (
                            <div className="dp-field-hint">
                              Rule {gap.ruleId}
                              {GAP_RULE_LABELS[gap.ruleId] ? `: ${GAP_RULE_LABELS[gap.ruleId]}` : ''}
                            </div>
                          )}
                      <button
                        type="button"
                        className="dp-link-btn"
                        aria-expanded={isExpanded}
                        onClick={() => toggleRationale(gap.id)}
                      >
                        {isExpanded ? 'Hide rationale' : 'Show rationale'}
                      </button>
                    </td>
                    <td>
                      {gap.relatedIssueKey ? (
                        <button
                          type="button"
                          className="dp-link-btn"
                          onClick={() => handleOpenIssueLink(gap)}
                        >
                          {gap.relatedIssueKey}
                        </button>
                      ) : (
                        <span>{gap.relatedEvidenceLabel}</span>
                      )}
                    </td>
                    <td>
                      <span
                        className={`dp-status dp-status--${gap.status.toLowerCase()}`}
                      >
                        {gap.status}
                      </span>
                      {canInspectLinkedEvidence && onInspectEvidence && (
                        <div>
                          <button
                            type="button"
                            className="dp-link-btn"
                            onClick={(event) =>
                              onInspectEvidence(
                                linkedEvidenceId,
                                event.currentTarget
                              )
                            }
                          >
                            View {linkedEvidenceId}
                          </button>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="dp-action-group">
                        {gap.status === 'Open' && (
                          <button
                            type="button"
                            className="dp-btn-secondary"
                            disabled={submittingId === gap.id}
                            onClick={() => openAcknowledgeForm(gap)}
                          >
                            Acknowledge
                          </button>
                        )}
                        {(gap.status === 'Open' ||
                          gap.status === 'Acknowledged') && (
                          <button
                            type="button"
                            className="dp-btn-secondary"
                            disabled={submittingId === gap.id}
                            onClick={() => openResolveForm(gap)}
                          >
                            Resolve
                          </button>
                        )}
                        {gap.status === 'Resolved' && (
                          <span className="dp-muted">Completed</span>
                        )}
                      </div>
                    </td>
                  </tr>

                  {isExpanded && (
                    <tr className="dp-detail-row">
                      <td colSpan={5}>
                        <div className="dp-rationale-box">
                          <p>
                            <strong>Rationale:</strong> {gap.rationale}
                          </p>
                          {gap.acknowledgeReason && (
                            <p>
                              <strong>Acknowledgement reason:</strong>{' '}
                              {gap.acknowledgeReason}
                            </p>
                          )}
                          {gap.resolutionNote && (
                            <p>
                              <strong>Resolution note:</strong>{' '}
                              {gap.resolutionNote}
                            </p>
                          )}
                          {gap.resolvedEvidenceId && (
                            <p>
                              <strong>Linked evidence:</strong>{' '}
                              {canInspectLinkedEvidence && onInspectEvidence ? (
                                <button
                                  type="button"
                                  className="dp-link-btn"
                                  onClick={(event) =>
                                    onInspectEvidence(
                                      gap.resolvedEvidenceId,
                                      event.currentTarget
                                    )
                                  }
                                >
                                  {gap.resolvedEvidenceId}
                                </button>
                              ) : (
                                gap.resolvedEvidenceId
                              )}
                            </p>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}

                  {isEditingAck && (
                    <tr className="dp-detail-row">
                      <td colSpan={5}>
                        <form
                          className="dp-inline-form"
                          onSubmit={(event) =>
                            handleAcknowledgeSubmit(event, gap)
                          }
                          noValidate
                        >
                          <h4>Acknowledge potential gap ({gap.id})</h4>
                          <label htmlFor={`ack-reason-${gap.id}`}>
                            Reason (minimum 10 characters)
                          </label>
                          <textarea
                            id={`ack-reason-${gap.id}`}
                            rows={2}
                            value={reasonInput}
                            onChange={(event) => {
                              setReasonInput(event.target.value);
                              if (formError) setFormError('');
                            }}
                            aria-invalid={Boolean(formError)}
                          />
                          <div className="dp-field-hint">
                            {reasonInput.trim().length}/10 minimum characters
                          </div>
                          {formError && (
                            <p className="dp-field-error" role="alert">
                              {formError}
                            </p>
                          )}
                          <div className="dp-form-actions">
                            <button
                              type="submit"
                              className="dp-btn-primary"
                              disabled={submittingId === gap.id}
                            >
                              Confirm acknowledge
                            </button>
                            <button
                              type="button"
                              className="dp-btn-secondary"
                              onClick={closeActionForm}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  )}

                  {isEditingResolve && (
                    <tr className="dp-detail-row">
                      <td colSpan={5}>
                        <form
                          className="dp-inline-form"
                          onSubmit={(event) => handleResolveSubmit(event, gap)}
                          noValidate
                        >
                          <h4>Resolve potential gap ({gap.id})</h4>
                          <label htmlFor={`resolve-note-${gap.id}`}>
                            Resolution note
                          </label>
                          <textarea
                            id={`resolve-note-${gap.id}`}
                            rows={2}
                            value={resolutionNoteInput}
                            onChange={(event) => {
                              setResolutionNoteInput(event.target.value);
                              if (formError) setFormError('');
                            }}
                          />
                          <label htmlFor={`resolve-evidence-${gap.id}`}>
                            Link to evidence record
                          </label>
                          <select
                            id={`resolve-evidence-${gap.id}`}
                            value={selectedEvidenceId}
                            onChange={(event) => {
                              setSelectedEvidenceId(event.target.value);
                              if (formError) setFormError('');
                            }}
                          >
                            <option value="">Select evidence...</option>
                            {evidenceOptions.map((ev) => (
                              <option key={ev.id} value={ev.id}>
                                {ev.id} — {ev.title}
                              </option>
                            ))}
                          </select>
                          {formError && (
                            <p className="dp-field-error" role="alert">
                              {formError}
                            </p>
                          )}
                          <div className="dp-form-actions">
                            <button
                              type="submit"
                              className="dp-btn-primary"
                              disabled={submittingId === gap.id}
                            >
                              Confirm resolve
                            </button>
                            <button
                              type="button"
                              className="dp-btn-secondary"
                              onClick={closeActionForm}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      )}

          <p>
            <small>
              {gaps.some((g) => g.isSample) ? 'Sample gaps shown are fictional. ' : ''}
              A gap means the information was not found in the evidence checked.
            </small>
          </p>
    </main>
  );
}

export default GapsView;
