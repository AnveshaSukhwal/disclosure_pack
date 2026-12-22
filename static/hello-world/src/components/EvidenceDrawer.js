import React, { useEffect, useRef, useState } from 'react';
import { getEvidenceDetail } from '../api';

import { releaseLabel } from '../releaseLabel';
const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function EvidenceDrawer({ evidenceId, onClose, returnFocusRef }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const drawerRef = useRef(null);
  const closeButtonRef = useRef(null);

  useEffect(() => {
    if (!evidenceId) {
      setDetail(null);
      setError('');
      return undefined;
    }

    let active = true;
    setLoading(true);
    setError('');

    getEvidenceDetail(evidenceId)
      .then((data) => {
        if (!active) return;
        if (!data) {
          setError('Record not found in the evidence checked.');
          setDetail(null);
        } else {
          setDetail(data);
        }
      })
      .catch(() => {
        if (active) {
          setError('Unable to load evidence details.');
          setDetail(null);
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
  }, [evidenceId]);

  useEffect(() => {
    if (!evidenceId) {
      return undefined;
    }

    if (closeButtonRef.current) {
      closeButtonRef.current.focus();
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'Tab' && drawerRef.current) {
        const focusable = Array.from(
          drawerRef.current.querySelectorAll(FOCUSABLE_SELECTOR)
        );
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const activeEl = document.activeElement;

        if (event.shiftKey) {
          if (activeEl === first || !drawerRef.current.contains(activeEl)) {
            event.preventDefault();
            last.focus();
          }
        } else if (activeEl === last || !drawerRef.current.contains(activeEl)) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (
        returnFocusRef &&
        returnFocusRef.current &&
        typeof returnFocusRef.current.focus === 'function'
      ) {
        returnFocusRef.current.focus();
      }
    };
  }, [evidenceId, onClose, returnFocusRef]);

  if (!evidenceId) {
    return null;
  }

  return (
    <div
      className="dp-drawer-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        ref={drawerRef}
        className="dp-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="evidence-drawer-title"
      >
        <div className="dp-drawer-header">
          <h3 id="evidence-drawer-title">
            {detail ? detail.title : 'Evidence details'}
          </h3>
          <button
            ref={closeButtonRef}
            type="button"
            className="dp-btn-secondary"
            onClick={onClose}
            aria-label="Close evidence details"
          >
            Close
          </button>
        </div>

        <div className="dp-drawer-body">
          {loading && <p>Loading sample evidence details...</p>}
          {error && <p role="alert">{error}</p>}

          {detail && !loading && (
            <>
              <dl className="dp-detail-list">
                  {detail.deletedInSource && (
                    <div>
                      <dt>Source status</dt>
                      <dd>
                        <span className="dp-badge dp-badge--high">
                          <span aria-hidden="true">▲ </span>Deleted in source
                        </span>
                      </dd>
                    </div>
                  )}
                <div>
                  <dt>Release</dt>
                  <dd>{detail.release ? `v${detail.release}` : '—'}</dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>{detail.source}</dd>
                </div>
                <div>
                  <dt>Category</dt>
                  <dd>{detail.category}</dd>
                </div>
                <div>
                  <dt>Classification</dt>
                  <dd>{detail.classification}</dd>
                </div>
                <div>
                  <dt>Hash</dt>
                  <dd>
                    <code className="dp-code-inline">{detail.hash}</code>
                  </dd>
                </div>
                {detail.algorithm && (
                  <div>
                    <dt>Hash algorithm</dt>
                    <dd>{detail.algorithm}</dd>
                  </div>
                )}
              </dl>

              <h4>Ledger history</h4>
              <ul className="dp-ledger-list">
                {(detail.history || []).map((entry, index) => (
                  <li key={index}>{entry}</li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div className="dp-drawer-footer">
          <p>
            {detail && detail.isSample && (<small>This record is fictional sample data.</small>)}
          </p>
          <button
            type="button"
            className="dp-btn-secondary"
            onClick={onClose}
          >
            Close details
          </button>
        </div>
      </aside>
    </div>
  );
}

export default EvidenceDrawer;
