import React, { useCallback, useEffect, useState } from 'react';
import { getSettings, saveSettings } from '../api';
import ErrorState from './ErrorState';
import LoadingState from './LoadingState';

const EVIDENCE_CATEGORIES = [
  'Design and architecture',
  'Testing and verification',
  'Known defects',
  'Other evidence',
];

const SLA_BOUNDS = {
  highGapHours: { min: 1, max: 168, label: 'High gap SLA (hours)' },
  mediumGapDays: { min: 1, max: 90, label: 'Medium gap SLA (days)' },
  lowGapDays: { min: 1, max: 180, label: 'Low gap SLA (days)' },
};

function settingsToForm(data) {
  const jiraIssueTypes = (data && data.categoryMapping && data.categoryMapping.jiraIssueTypes) || {};
  const confluenceLabelsObj =
    (data && data.categoryMapping && data.categoryMapping.confluenceLabels) || {};
  const scopeRules = (data && data.scopeRules) || {};
  const ruleToggles = (data && data.ruleToggles) || {};
  const slaThresholds = (data && data.slaThresholds) || {};

  return {
    jiraIssueTypes: { ...jiraIssueTypes },
    confluenceLabels: Object.entries(confluenceLabelsObj).map(([label, category]) => ({
      label,
      category,
    })),
    includeJiraProjects: (scopeRules.includeJiraProjects || []).join(', '),
    includeConfluenceSpaces: (scopeRules.includeConfluenceSpaces || []).join(', '),
    includeBitbucketRepos: (scopeRules.includeBitbucketRepos || []).join(', '),
    ruleToggles: {
      requireRiskAcceptanceForKnownDefects: Boolean(
        ruleToggles.requireRiskAcceptanceForKnownDefects
      ),
      requireTestEvidenceForCompletedWork: Boolean(
        ruleToggles.requireTestEvidenceForCompletedWork
      ),
      requireArchitectureLinkPerRelease: Boolean(
        ruleToggles.requireArchitectureLinkPerRelease
      ),
    },
    slaThresholds: {
      highGapHours: String(
        slaThresholds.highGapHours !== undefined ? slaThresholds.highGapHours : 48
      ),
      mediumGapDays: String(
        slaThresholds.mediumGapDays !== undefined ? slaThresholds.mediumGapDays : 7
      ),
      lowGapDays: String(
        slaThresholds.lowGapDays !== undefined ? slaThresholds.lowGapDays : 14
      ),
    },
  };
}

function parseList(raw) {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function formToPayload(form) {
  const confluenceLabels = {};
  form.confluenceLabels.forEach((row) => {
    const key = row.label.trim();
    if (key) {
      confluenceLabels[key] = row.category;
    }
  });

  return {
    categoryMapping: {
      jiraIssueTypes: { ...form.jiraIssueTypes },
      confluenceLabels,
    },
    scopeRules: {
      includeJiraProjects: parseList(form.includeJiraProjects),
      includeConfluenceSpaces: parseList(form.includeConfluenceSpaces),
      includeBitbucketRepos: parseList(form.includeBitbucketRepos),
    },
    ruleToggles: { ...form.ruleToggles },
    slaThresholds: {
      highGapHours: Number(form.slaThresholds.highGapHours),
      mediumGapDays: Number(form.slaThresholds.mediumGapDays),
      lowGapDays: Number(form.slaThresholds.lowGapDays),
    },
  };
}

function validateForm(form) {
  const errors = {};

  if (form.confluenceLabels.length === 0) {
    errors.confluenceLabels = 'Add at least one Confluence label mapping.';
  } else {
    const seen = new Set();
    form.confluenceLabels.forEach((row, index) => {
      const trimmed = row.label.trim();
      if (!trimmed) {
        errors[`confluenceLabel_${index}`] = 'Confluence label cannot be empty.';
      } else if (seen.has(trimmed.toLowerCase())) {
        errors[`confluenceLabel_${index}`] = `Duplicate label "${trimmed}".`;
      } else {
        seen.add(trimmed.toLowerCase());
      }
    });
  }

  const jiraProjects = parseList(form.includeJiraProjects);
  if (jiraProjects.length === 0) {
    errors.includeJiraProjects = 'Enter at least one Jira project key (for example, MED).';
  } else if (jiraProjects.some((key) => !/^[A-Z][A-Z0-9_]*$/.test(key))) {
    errors.includeJiraProjects =
      'Jira project keys must be uppercase letters/numbers (for example, MED, ENG_1).';
  }

  const confluenceSpaces = parseList(form.includeConfluenceSpaces);
  if (confluenceSpaces.length === 0) {
    errors.includeConfluenceSpaces =
      'Enter at least one Confluence space key (for example, ENG, QA).';
  } else if (confluenceSpaces.some((key) => !/^[A-Za-z0-9_~-]+$/.test(key))) {
    errors.includeConfluenceSpaces =
      'Confluence space keys may only contain letters, numbers, underscores, hyphens, or ~.';
  }

  const bitbucketRepos = parseList(form.includeBitbucketRepos);
  if (bitbucketRepos.length === 0) {
    errors.includeBitbucketRepos =
      'Enter at least one Bitbucket repository slug (for example, device-firmware).';
  } else if (bitbucketRepos.some((slug) => !/^[a-zA-Z0-9._-]+$/.test(slug))) {
    errors.includeBitbucketRepos =
      'Bitbucket repository slugs may only contain letters, numbers, dots, underscores, or hyphens.';
  }

  Object.entries(SLA_BOUNDS).forEach(([field, bounds]) => {
    const raw = String(form.slaThresholds[field] || '').trim();
    const num = Number(raw);
    if (!raw || !Number.isInteger(num) || num < bounds.min || num > bounds.max) {
      errors[field] = `${bounds.label} must be a whole number between ${bounds.min} and ${bounds.max}.`;
    }
  });

  return errors;
}

function AdminPageView() {
  const [savedForm, setSavedForm] = useState(null);
  const [draftForm, setDraftForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  const retryLoad = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getSettings()
      .then((data) => {
        if (!active) return;
        const normalized = settingsToForm(data);
        setSavedForm(normalized);
        setDraftForm(normalized);
        setLoadError('');
      })
      .catch(() => {
        if (active) {
          setLoadError('Unable to load sample settings.');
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

  const isDirty =
    Boolean(savedForm && draftForm) &&
    JSON.stringify(savedForm) !== JSON.stringify(draftForm);

  useEffect(() => {
    if (!isDirty) return undefined;
    const handleBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isDirty]);

  const updateDraft = (updater) => {
    setSaveMessage('');
    setSaveError('');
    setDraftForm((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (Object.keys(errors).length > 0) {
        setErrors(validateForm(next));
      }
      return next;
    });
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (!draftForm) return;

    const validationErrors = validateForm(draftForm);
    setErrors(validationErrors);
    setSaveMessage('');
    setSaveError('');

    if (Object.keys(validationErrors).length > 0) {
      setSaveError('Please fix the highlighted validation errors before saving.');
      return;
    }

    setSaving(true);
    try {
      const saved = await saveSettings(formToPayload(draftForm));
      const normalized = settingsToForm(saved);
      setSavedForm(normalized);
      setDraftForm(normalized);
      setErrors({});
      setSaveMessage('Settings saved.');
    } catch (err) {
      setSaveError(
        `Could not save settings. ${err && err.message ? err.message : ''}`.trim()
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (!savedForm) return;
    setDraftForm(JSON.parse(JSON.stringify(savedForm)));
    setErrors({});
    setSaveError('');
    setSaveMessage('Changes reset to last saved settings.');
  };

  return (
    <div className="dp-shell">
      <header className="dp-header">
        <h1>Disclosure Pack settings</h1>
        <p>Category mapping, scope rules, gap checks, and SLA thresholds</p>
      </header>

      <main id="main-content" tabIndex={-1}>
        {loading && <LoadingState label="Loading sample settings..." rows={5} />}
        {loadError && (
          <ErrorState
            title="Unable to load settings"
            message={loadError}
            onRetry={retryLoad}
          />
        )}

        {isDirty && (
          <p className="dp-notice dp-notice--warning" role="status">
            <strong>Unsaved changes.</strong> Save settings or Reset to discard
            your edits.
          </p>
        )}

        {saveError && (
          <p className="dp-error" role="alert">
            {saveError}
          </p>
        )}

        {saveMessage && (
          <p className="dp-notice dp-notice--info" role="status" aria-live="polite">
            {saveMessage}
          </p>
        )}

        {draftForm && !loading && (
          <form onSubmit={handleSave} noValidate className="dp-stack">
            <section className="dp-form-section">
              <h2>Category mapping</h2>
              <p className="dp-muted">
                Map Jira issue types and Confluence labels to Disclosure Pack
                evidence categories.
              </p>

              <h3>Jira issue types</h3>
              <table>
                <thead>
                  <tr>
                    <th>Jira issue type</th>
                    <th>Evidence category</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(draftForm.jiraIssueTypes).map(
                    ([issueType, category]) => (
                      <tr key={issueType}>
                        <td>{issueType}</td>
                        <td>
                          <select
                            aria-label={`Evidence category for Jira ${issueType}`}
                            value={category}
                            onChange={(event) => {
                              const nextVal = event.target.value;
                              updateDraft((prev) => ({
                                ...prev,
                                jiraIssueTypes: {
                                  ...prev.jiraIssueTypes,
                                  [issueType]: nextVal,
                                },
                              }));
                            }}
                          >
                            {EVIDENCE_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>

              <h3>Confluence labels</h3>
              {errors.confluenceLabels && (
                <p className="dp-field-error" role="alert">
                  {errors.confluenceLabels}
                </p>
              )}
              <table>
                <thead>
                  <tr>
                    <th>Confluence label</th>
                    <th>Evidence category</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {draftForm.confluenceLabels.map((row, index) => (
                    <tr key={index}>
                      <td>
                        <input
                          type="text"
                          aria-label={`Confluence label ${index + 1}`}
                          value={row.label}
                          aria-invalid={Boolean(errors[`confluenceLabel_${index}`])}
                          onChange={(event) => {
                            const nextLabel = event.target.value;
                            updateDraft((prev) => ({
                              ...prev,
                              confluenceLabels: prev.confluenceLabels.map((item, i) =>
                                i === index ? { ...item, label: nextLabel } : item
                              ),
                            }));
                          }}
                        />
                        {errors[`confluenceLabel_${index}`] && (
                          <div className="dp-field-error" role="alert">
                            {errors[`confluenceLabel_${index}`]}
                          </div>
                        )}
                      </td>
                      <td>
                        <select
                          aria-label={`Evidence category for Confluence label ${index + 1}`}
                          value={row.category}
                          onChange={(event) => {
                            const nextCat = event.target.value;
                            updateDraft((prev) => ({
                              ...prev,
                              confluenceLabels: prev.confluenceLabels.map((item, i) =>
                                i === index ? { ...item, category: nextCat } : item
                              ),
                            }));
                          }}
                        >
                          {EVIDENCE_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="dp-btn-secondary"
                          disabled={draftForm.confluenceLabels.length <= 1}
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              confluenceLabels: prev.confluenceLabels.filter(
                                (_, i) => i !== index
                              ),
                            }))
                          }
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <button
                type="button"
                className="dp-btn-secondary dp-mt-sm"
                onClick={() =>
                  updateDraft((prev) => ({
                    ...prev,
                    confluenceLabels: [
                      ...prev.confluenceLabels,
                      { label: '', category: EVIDENCE_CATEGORIES[0] },
                    ],
                  }))
                }
              >
                Add Confluence label
              </button>
            </section>

            <section className="dp-form-section">
              <h2>Scope rules</h2>
              <p className="dp-muted">
                Comma-separated project keys, Confluence spaces, and Bitbucket
                repositories checked for evidence.
              </p>

              <div className="dp-field-group">
                <label htmlFor="scope-jira-projects">
                  <strong>Jira project keys</strong>
                </label>
                <input
                  id="scope-jira-projects"
                  type="text"
                  value={draftForm.includeJiraProjects}
                  aria-invalid={Boolean(errors.includeJiraProjects)}
                  onChange={(event) => {
                    const value = event.target.value;
                    updateDraft((prev) => ({
                      ...prev,
                      includeJiraProjects: value,
                    }));
                  }}
                />
                {errors.includeJiraProjects && (
                  <p className="dp-field-error" role="alert">
                    {errors.includeJiraProjects}
                  </p>
                )}
              </div>

              <div className="dp-field-group">
                <label htmlFor="scope-confluence-spaces">
                  <strong>Confluence space keys</strong>
                </label>
                <input
                  id="scope-confluence-spaces"
                  type="text"
                  value={draftForm.includeConfluenceSpaces}
                  aria-invalid={Boolean(errors.includeConfluenceSpaces)}
                  onChange={(event) => {
                    const value = event.target.value;
                    updateDraft((prev) => ({
                      ...prev,
                      includeConfluenceSpaces: value,
                    }));
                  }}
                />
                {errors.includeConfluenceSpaces && (
                  <p className="dp-field-error" role="alert">
                    {errors.includeConfluenceSpaces}
                  </p>
                )}
              </div>

              <div className="dp-field-group">
                <label htmlFor="scope-bitbucket-repos">
                  <strong>Bitbucket repositories</strong>
                </label>
                <input
                  id="scope-bitbucket-repos"
                  type="text"
                  value={draftForm.includeBitbucketRepos}
                  aria-invalid={Boolean(errors.includeBitbucketRepos)}
                  onChange={(event) => {
                    const value = event.target.value;
                    updateDraft((prev) => ({
                      ...prev,
                      includeBitbucketRepos: value,
                    }));
                  }}
                />
                {errors.includeBitbucketRepos && (
                  <p className="dp-field-error" role="alert">
                    {errors.includeBitbucketRepos}
                  </p>
                )}
              </div>
            </section>

            <section className="dp-form-section">
              <h2>Rule toggles</h2>
              <p className="dp-muted">
                Flag a potential gap when supporting evidence is not found in the
                evidence checked.
              </p>

              <label className="dp-checkbox-row">
                <input
                  type="checkbox"
                  checked={
                    draftForm.ruleToggles.requireRiskAcceptanceForKnownDefects
                  }
                  onChange={(event) => {
                    const checked = event.target.checked;
                    updateDraft((prev) => ({
                      ...prev,
                      ruleToggles: {
                        ...prev.ruleToggles,
                        requireRiskAcceptanceForKnownDefects: checked,
                      },
                    }));
                  }}
                />
                <span>Require recorded risk acceptance for known defects</span>
              </label>

              <label className="dp-checkbox-row">
                <input
                  type="checkbox"
                  checked={
                    draftForm.ruleToggles.requireTestEvidenceForCompletedWork
                  }
                  onChange={(event) => {
                    const checked = event.target.checked;
                    updateDraft((prev) => ({
                      ...prev,
                      ruleToggles: {
                        ...prev.ruleToggles,
                        requireTestEvidenceForCompletedWork: checked,
                      },
                    }));
                  }}
                />
                <span>Require test evidence for completed work</span>
              </label>

              <label className="dp-checkbox-row">
                <input
                  type="checkbox"
                  checked={
                    draftForm.ruleToggles.requireArchitectureLinkPerRelease
                  }
                  onChange={(event) => {
                    const checked = event.target.checked;
                    updateDraft((prev) => ({
                      ...prev,
                      ruleToggles: {
                        ...prev.ruleToggles,
                        requireArchitectureLinkPerRelease: checked,
                      },
                    }));
                  }}
                />
                <span>Require architecture document linked per release</span>
              </label>
            </section>

            <section className="dp-form-section">
              <h2>SLA thresholds</h2>

              {Object.entries(SLA_BOUNDS).map(([field, bounds]) => (
                <div key={field} className="dp-field-group">
                  <label htmlFor={`sla-${field}`}>
                    <strong>{bounds.label}</strong> (min {bounds.min}, max{' '}
                    {bounds.max})
                  </label>
                  <input
                    id={`sla-${field}`}
                    type="number"
                    min={bounds.min}
                    max={bounds.max}
                    step={1}
                    value={draftForm.slaThresholds[field]}
                    aria-invalid={Boolean(errors[field])}
                    onChange={(event) => {
                      const value = event.target.value;
                      updateDraft((prev) => ({
                        ...prev,
                        slaThresholds: {
                          ...prev.slaThresholds,
                          [field]: value,
                        },
                      }));
                    }}
                  />
                  {errors[field] && (
                    <p className="dp-field-error" role="alert">
                      {errors[field]}
                    </p>
                  )}
                </div>
              ))}
            </section>

            <div className="dp-form-actions">
              <button
                type="submit"
                className="dp-btn-primary"
                disabled={saving || !isDirty}
              >
                {saving ? 'Saving...' : 'Save settings'}
              </button>
              <button
                type="button"
                className="dp-btn-secondary"
                disabled={saving || !isDirty}
                onClick={handleReset}
              >
                Reset
              </button>
            </div>
          </form>
        )}

        <p className="dp-mt-md">
          <small>
            Sample configuration only. A potential gap means the information was
            not found in the evidence checked.
          </small>
        </p>
      </main>
    </div>
  );
}

export default AdminPageView;
