import React, { useEffect, useRef, useState } from 'react';
import {triggerReleaseSync, getJobStatus } from './api';

const POLL_MS = 2000;
const MAX_POLLS = 60; // about two minutes

// The job status names are a guess. Check what jobRunner returns and adjust these two tests.
const isDone = (s) => /complete|success|done|finished/i.test(String(s || ''));
const isFailed = (s) => /fail|error|dead/i.test(String(s || ''));

export default function SyncPanel({ version, onDone }) {
  const [phase, setPhase] = useState('idle'); // idle | running | done | error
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
      const job = await triggerReleaseSync(version);
      const jobId = job && (job.jobId || job.id);
      if (!jobId) throw new Error('The sync started but returned no job id.');
      for (let i = 0; i < MAX_POLLS; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        if (!mounted.current) return;
        const status = await getJobStatus(jobId);
        const label = status && (status.status || status.state);
        if (isFailed(label)) throw new Error(`The sync reported: ${label}.`);
        if (isDone(label)) {
          setPhase('done');
          setMessage('Sync complete. Evidence and gap counts are up to date.');
          if (onDone) onDone();
          return;
        }
        setMessage(`Sync in progress (${label || 'working'})…`);
      }
      throw new Error('The sync is taking longer than expected. Check again later.');
    } catch (err) {
      if (!mounted.current) return;
      setPhase('error');
      setMessage(`Sync did not finish: ${err && err.message ? err.message : 'unknown error.'}`);
    }
  }

  return (
    
    <section aria-labelledby="sync-heading">
      <h3 id="sync-heading">Evidence sync</h3>
      <p>
        Collect evidence for v{version} from the Jira projects and Confluence
        spaces in Settings. Anything not found is reported as a potential gap.
      </p>
      <button type="button" onClick={handleSync} disabled={phase === 'running'}>
        {phase === 'running' ? 'Syncing…' : 'Sync evidence'}
      </button>
      <p role="status" aria-live="polite">{message}</p>
    </section>
  );
}