import React, { useState } from 'react';
import './App.css';

const screens = ['Dashboard', 'Evidence', 'Gaps', 'Holds', 'Bundle'];

function App() {
  const [activeScreen, setActiveScreen] = useState('Dashboard');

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

      <hr />

      {activeScreen === 'Dashboard' && (
        <main>
          <h2>Release overview</h2>
          <p><strong>Release:</strong> v2.4</p>
          <p><strong>Evidence items:</strong> 72</p>
          <p><strong>Open gaps:</strong> 3</p>
          <p><strong>Active holds:</strong> 1</p>

          <h3>Priority gaps</h3>
          <ul>
            <li>High: Risk acceptance not found for MED-142</li>
            <li>Medium: Test evidence missing for MED-167</li>
            <li>Medium: Architecture document not linked</li>
          </ul>
        </main>
      )}

      {activeScreen === 'Evidence' && (
        <main>
          <h2>Evidence</h2>
          <p>The evidence list will appear here.</p>
        </main>
      )}

      {activeScreen === 'Gaps' && (
        <main>
          <h2>Gaps</h2>
          <p>Potential evidence gaps will appear here.</p>
        </main>
      )}

      {activeScreen === 'Holds' && (
        <main>
          <h2>Legal holds</h2>
          <p>
            A hold preserves a snapshot; it does not prevent deletion
            of the original Jira issue.
          </p>
        </main>
      )}

      {activeScreen === 'Bundle' && (
        <main>
          <h2>Disclosure bundle</h2>
          <p>The bundle preview and generation flow will appear here.</p>
        </main>
      )}

      <hr />
      <p><small>Prototype with fictional data. Readiness tooling, not legal advice.</small></p>
    </div>
  );
}

export default App;