import React, { useEffect, useRef, useState } from 'react';
import { triggerReleaseSync, getJobStatus } from './api';
import { releaseLabel } from './releaseLabel';
const POLL_MS = 2000;
const MAX_POLLS = 60; // about two minutes

// Real job statuses from src/platform/asyncJobs.js:
// 'queued' | 'in_progress' | 'completed' | 'failed'
const STATUS_LABELS = {
  queued: 'Queued',
  in_progress: 'In progress',
  completed: 'Completed',
  failed: 'Failed',
};

function isSetupRequiredError(message) {
  const text = String(message || '').toLowerCase();
  return (
    text.includes('register the release') ||
    text.includes('configure allowed jira projects') ||
    text.includes('release scope is empty')
  );
}

export default function SyncPanel({ version, onDone }) {
  // idle | running | done | empty | incomplete | needs_setup | error
  const [phase, setPhase] = useState('idle');
  const [message, setMessage] = useState('');
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function handleSync() {
    if (phase === 'running') return;
    setPhase('running');
    setMessage('Starting sync…');
    try {
      const response = await triggerReleaseSync(version);
      const jobId =
        response && (response.jobId || (response.job && response.job.jobId));
      if (!jobId) {
        throw new Error('The sync started but returned no job id.');
      }

      if (response.deduplicated) {
        setMessage('A sync for this release is already queued. Checking progress…');
      }

      for (let i = 0; i < MAX_POLLS; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        if (!mounted.current) return;

        const job = await getJobStatus(jobId);
        const state = job && job.status;

        if (!state) {
          setMessage('Waiting for sync job status…');
          continue;
        }

        if (state === 'failed') {
          const detail = job && job.error ? job.error : 'Unknown job error.';
          throw new Error(detail);
        }

        if (state === 'completed') {
          const summary = (job && job.summary) || {};
          const processed =
            typeof summary.processed === 'number' ? summary.processed : null;
          const inaccessible =
            typeof summary.inaccessible === 'number' ? summary.inaccessible : 0;
          const incomplete =
            summary.complete === false ||
            summary.status === 'incomplete' ||
            inaccessible > 0;

          if (processed === 0 && inaccessible === 0) {
            setPhase('empty');
            setMessage(
              'No matching evidence found in the evidence checked for this release scope.'
            );
          } else if (incomplete) {
            setPhase('incomplete');
            setMessage(
              `Sync finished with incomplete coverage: ${
                processed ?? 0
              } item(s) processed, ${inaccessible} inaccessible or not found in the evidence checked.`
            );
          } else {
            setPhase('done');
            setMessage(
              `Sync complete: ${
                processed ?? '0'
              } evidence item(s) processed. Evidence and gap counts refreshed.`
            );
          }

          if (onDone) onDone();
          return;
        }

        const label = STATUS_LABELS[state] || state;
        const progressCount =
          job && job.summary && typeof job.summary.processed === 'number'
            ? ` (${job.summary.processed} processed so far)`
            : '';
        setMessage(`Sync ${label.toLowerCase()}${progressCount}…`);
      }

      throw new Error(
        'The sync is taking longer than expected. Please check again in a minute.'
      );
    } catch (err) {
      if (!mounted.current) return;
      const errMsg = err && err.message ? err.message : 'Unknown error.';
      if (isSetupRequiredError(errMsg)) {
        setPhase('needs_setup');
        setMessage(
          `Sync needs one-time admin setup before it can run for ${releaseLabel(version)}. The rest of Disclosure Pack continues to work.`
        );
      } else {
        setPhase('error');
        setMessage(`Sync did not finish: ${errMsg}`);
      }
    }
  }

  return (
    <section aria-labelledby="sync-heading">
      <h3 id="sync-heading">Evidence sync</h3>
      <p>
        Collect evidence for {releaseLabel(version)} from the Jira projects and Confluence
        spaces configured in Settings. Anything not found in the evidence
        checked is reported as a potential gap.
      </p>
      <button
        type="button"
        className="dp-btn-secondary"
        onClick={handleSync}
        disabled={phase === 'running'}
      >
        {phase === 'running' ? 'Syncing…' : 'Sync evidence'}
      </button>
      {message && (
        <p
          role={phase === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={
            phase === 'error'
              ? 'dp-error'
              : phase === 'needs_setup' || phase === 'incomplete' || phase === 'empty'
              ? 'dp-notice dp-notice--warning'
              : 'dp-notice dp-notice--info'
          }
        >
          {message}
        </p>
      )}
    </section>
  );
}
