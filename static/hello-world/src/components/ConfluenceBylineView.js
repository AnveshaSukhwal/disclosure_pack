import React, { useCallback, useEffect, useState } from 'react';
import { getPageTags, getReleases, savePageTags } from '../api';
import ErrorState from './ErrorState';
import LoadingState from './LoadingState';
import { releaseLabel } from '../releaseLabel';
const CLASSIFICATION_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: 'confidential', label: 'Confidential' },
  { value: 'trade_secret', label: 'Trade secret' },
];

function ConfluenceBylineView({ context }) {
  const contentId =
    (context &&
      context.extension &&
      context.extension.content &&
      context.extension.content.id) ||
    'DOC-01';
  const spaceKey =
    (context &&
      context.extension &&
      context.extension.space &&
      context.extension.space.key) ||
    'ENG';

  const [releases, setReleases] = useState([]);
  const [classification, setClassification] = useState('none');
  const [release, setRelease] = useState('2.4');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  const retryLoad = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    setSaveError('');
    setSaveSuccess('');

    Promise.all([getPageTags(contentId, spaceKey), getReleases()])
      .then(([tagData, releaseList]) => {
        if (!active) return;
        const safeReleases = Array.isArray(releaseList) ? releaseList : [];
        setReleases(safeReleases);
        if (tagData) {
          setClassification(tagData.classification || 'none');
          setRelease(
            tagData.release ||
              (safeReleases[0] ? safeReleases[0].version : '2.4')
          );
          setUpdatedAt(tagData.updatedAt || null);
        }
      })
      .catch(() => {
        if (active) {
          setLoadError('Unable to load Confluence page tagging data.');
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
  }, [contentId, spaceKey, reloadToken]);

  const handleSave = async (event) => {
    event.preventDefault();
    if (saving || loading) return;

    setSaving(true);
    setSaveError('');
    setSaveSuccess('');

    try {
      const saved = await savePageTags({
        contentId,
        spaceKey,
        classification,
        release,
      });
      setClassification(saved.classification);
      setRelease(saved.release);
      setUpdatedAt(saved.updatedAt || null);
      const labelObj = CLASSIFICATION_OPTIONS.find(
        (opt) => opt.value === saved.classification
      );
      setSaveSuccess(
        `Saved tags: ${
          labelObj ? labelObj.label : saved.classification
        } for release ${releaseLabel(saved.release)}.`
      );
    } catch (err) {
      setSaveError(
        `Could not save page tags. ${err && err.message ? err.message : ''}`.trim()
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="dp-shell dp-shell--compact">
      <header className="dp-header">
        <h1>Disclosure Pack</h1>
        <p>Confluence evidence tagging</p>
      </header>

      <main id="main-content" tabIndex={-1}>
        <h2>Page classification and release</h2>
        <p>
          <strong>Content ID:</strong> {contentId} &middot;{' '}
          <strong>Space:</strong> {spaceKey}
        </p>

        {loading && <LoadingState label="Loading page tags..." rows={2} compact />}
        {loadError && (
          <ErrorState
            title="Unable to load page tags"
            message={loadError}
            onRetry={retryLoad}
          />
        )}
        {saveError && (
          <p className="dp-error" role="alert">
            {saveError}
          </p>
        )}
        {saveSuccess && (
          <p className="dp-notice dp-notice--info" role="status" aria-live="polite">
            {saveSuccess}
          </p>
        )}

        {!loading && !loadError && (
          <form onSubmit={handleSave} className="dp-stack">
            <div className="dp-field-group">
              <label htmlFor="page-tag-classification">
                <strong>Classification</strong>
              </label>
              <select
                id="page-tag-classification"
                value={classification}
                disabled={saving}
                onChange={(event) => {
                  setClassification(event.target.value);
                  setSaveSuccess('');
                  setSaveError('');
                }}
              >
                {CLASSIFICATION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="dp-field-group">
              <label htmlFor="page-tag-release">
                <strong>Release</strong>
              </label>
              <select
                id="page-tag-release"
                value={release}
                disabled={saving}
                onChange={(event) => {
                  setRelease(event.target.value);
                  setSaveSuccess('');
                  setSaveError('');
                }}
              >
                {releases.map((rel) => (
                  <option key={rel.version} value={rel.version}>
                    {rel.label || `v${rel.version}`}
                  </option>
                ))}
              </select>
            </div>

            <div className="dp-form-actions">
              <button
                type="submit"
                className="dp-btn-primary"
                disabled={saving}
              >
                {saving ? 'Saving...' : 'Save tags'}
              </button>
            </div>

            {updatedAt && (
              <p className="dp-field-hint">Last updated: {updatedAt}</p>
            )}
          </form>
        )}

        <p className="dp-mt-md">
          <small>
            Sample Confluence page tags. Potential gaps mean information was not
            found in the evidence checked.
          </small>
        </p>
      </main>
    </div>
  );
}

export default ConfluenceBylineView;
