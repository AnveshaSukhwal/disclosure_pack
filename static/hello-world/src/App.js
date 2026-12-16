import React, { useState } from 'react';
import './App.css';

const screens = ['Dashboard', 'Evidence', 'Gaps', 'Holds', 'Bundle'];


// Sample data for the prototype, not real evidence or hashes.
const evidenceItems = [
  {
    id: 'MED-142',
    release: '2.4',
    title: 'Sensor reading defect',
    source: 'Jira',
    category: 'Known defects',
    classification: 'None',
    hash: 'sample-hash-med-142',
    history: ['Captured on 10 Dec', 'Updated on 12 Dec'],
  },
  {
    id: 'DOC-01',
    release: '2.4',
    title: 'Device architecture overview',
    source: 'Confluence',
    category: 'Design and architecture',
    classification: 'Protected, pending counsel',
    hash: 'sample-hash-doc-01',
    history: ['Captured on 9 Dec'],
  },
  {
    id: 'DOC-02',
    release: '2.4',
    title: 'Release verification results',
    source: 'Confluence',
    category: 'Testing and verification',
    classification: 'None',
    hash: 'sample-hash-doc-02',
    history: ['Captured on 11 Dec'],
  },
  {
    id: 'MED-098',
    release: '2.3',
    title: 'Battery test results',
    source: 'Jira',
    category: 'Testing and verification',
    classification: 'None',
    hash: 'sample-hash-med-098',
    history: ['Captured on 1 Dec'],
  },
];
// Fictional data used until the team agrees on shared fixtures.
const releases = {
  '2.4': {
    evidence: {
      'Design and architecture': 12,
      'Testing and verification': 28,
      'Known defects': 18,
      'Other evidence': 14,
    },
    gaps: { High: 1, Medium: 2, Low: 0 },
    activeHolds: 1,
  },
  '2.3': {
    evidence: {
      'Design and architecture': 8,
      'Testing and verification': 20,
      'Known defects': 10,
      'Other evidence': 12,
    },
    gaps: { High: 0, Medium: 1, Low: 1 },
    activeHolds: 0,
  },
};

function App() {
  const [activeScreen, setActiveScreen] = useState('Dashboard');
  const [selectedRelease, setSelectedRelease] = useState('2.4');
  const [sourceFilter, setSourceFilter] = useState('All');
  const [selectedEvidenceId, setSelectedEvidenceId] = useState(null);
  const currentRelease = releases[selectedRelease];
  const visibleEvidence = evidenceItems.filter((item) => {
  const matchesRelease = item.release === selectedRelease;
  const matchesSource = sourceFilter === 'All' || item.source === sourceFilter;
  return matchesRelease && matchesSource;
});

const selectedEvidence = visibleEvidence.find(
  (item) => item.id === selectedEvidenceId
);
  return (
    <div>
      <h1>Disclosure Pack</h1>
      <p>Evidence readiness for product releases</p>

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
        <main>
          <h2>Release overview</h2>

          <label htmlFor="release-select">
            <strong>Release: </strong>
          </label>
          <select
            id="release-select"
            value={selectedRelease}
            onChange={(event) => setSelectedRelease(event.target.value)}
          >
            {Object.keys(releases).map((version) => (
              <option key={version} value={version}>
                v{version}
              </option>
            ))}
          </select>

          {currentRelease.activeHolds > 0 ? (
            <p>
              <strong>Snapshot hold active.</strong> A hold preserves a
              snapshot but does not prevent deletion of the original issue.
            </p>
          ) : (
            <p>No active holds for this release.</p>
          )}

          <h3>Evidence by category</h3>
          <ul>
            {Object.entries(currentRelease.evidence).map(([category, count]) => (
              <li key={category}>{category}: {count}</li>
            ))}
          </ul>

          <h3>Open gaps by severity</h3>
          <ul>
            {Object.entries(currentRelease.gaps).map(([severity, count]) => (
              <li key={severity}>{severity}: {count}</li>
            ))}
          </ul>
        </main>
      )}

{activeScreen === 'Evidence' && (
  <main>
    <h2>Evidence</h2>
    <p>Sample records for release v{selectedRelease}.</p>

    <label htmlFor="source-filter">Filter by source: </label>
    <select
      id="source-filter"
      value={sourceFilter}
      onChange={(event) => setSourceFilter(event.target.value)}
    >
      <option value="All">All sources</option>
      <option value="Jira">Jira</option>
      <option value="Confluence">Confluence</option>
    </select>

    {visibleEvidence.length === 0 ? (
      <p>No sample evidence matches this filter.</p>
    ) : (
      <table>
        <thead>
          <tr>
            <th>Title</th>
            <th>Source</th>
            <th>Category</th>
            <th>Classification</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {visibleEvidence.map((item) => (
            <tr key={item.id}>
              <td>{item.title}</td>
              <td>{item.source}</td>
              <td>{item.category}</td>
              <td>{item.classification}</td>
              <td>
                <button
                  type="button"
                  onClick={() => setSelectedEvidenceId(item.id)}
                >
                  View details
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    )}

    {selectedEvidence && (
      <section aria-label="Evidence details">
        <h3>{selectedEvidence.title}</h3>
        <p><strong>Source ID:</strong> {selectedEvidence.id}</p>
        <p><strong>Sample hash:</strong> {selectedEvidence.hash}</p>

        <h4>Sample ledger history</h4>
        <ul>
          {selectedEvidence.history.map((entry, index) => (
            <li key={index}>{entry}</li>
          ))}
        </ul>

        <button type="button" onClick={() => setSelectedEvidenceId(null)}>
          Close details
        </button>
      </section>
    )}

    <p><small>All records, hashes and history shown are fictional.</small></p>
  </main>
)}
{activeScreen === 'Gaps' && (
  <main>
    <h2>Evidence gaps</h2>
    <p>
      Review potential gaps in the evidence collected for this release.
    </p>

    <table>
      <thead>
        <tr>
          <th>Severity</th>
          <th>Potential gap</th>
          <th>Related evidence</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>High</td>
          <td>No recorded risk acceptance found for a known defect</td>
          <td>MED-142</td>
          <td>Open</td>
        </tr>
        <tr>
          <td>Medium</td>
          <td>Test evidence not found for completed work</td>
          <td>MED-167</td>
          <td>Open</td>
        </tr>
        <tr>
          <td>Medium</td>
          <td>Architecture document not linked to the release</td>
          <td>Release v2.4</td>
          <td>Open</td>
        </tr>
      </tbody>
    </table>

    <p>
      <small>
        Sample gaps only. A gap means the information was not found
        in the evidence checked.
      </small>
    </p>
  </main>
)}

 {activeScreen === 'Holds' && (
  <main>
    <h2>Legal holds</h2>
    <p>
      A hold preserves a snapshot; it does not prevent deletion
      of the original Jira issue.
    </p>

    <h3>Sample hold</h3>
    <p><strong>Name:</strong> Release v2.4 review</p>
    <p><strong>Scope:</strong> Release v2.4</p>
    <p><strong>Status:</strong> Active</p>

    <button type="button" disabled>
      Create hold — coming soon
    </button>

    <p><small>This is fictional data; no real hold is active.</small></p>
  </main>
)}

{activeScreen === 'Bundle' && (
  <main>
    <h2>Disclosure bundle</h2>
    <p>Preview the evidence before generating a bundle for review.</p>

    <h3>Sample preview</h3>
    <p><strong>Release:</strong> v2.4</p>
    <p><strong>Evidence items:</strong> 72</p>
    <p><strong>Open gaps:</strong> 3</p>
    <p><strong>Active holds:</strong> 1</p>

    <button type="button" disabled>
      Generate bundle — coming soon
    </button>

    <p>
      <small>
        This is a mock preview. Bundle generation is not connected yet.
      </small>
    </p>
  </main>
)}

      <p>
        <small>
          Prototype with fictional data. Readiness tooling, not legal advice.
        </small>
      </p>
    </div>
  );
}

export default App;