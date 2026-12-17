import React, { useCallback, useEffect, useState } from 'react';
import './App.css';
import { getContext, isBrowserDevMode, isDemoPresentationMode } from './api';
import AdminPageView from './components/AdminPageView';
import ConfluenceBylineView from './components/ConfluenceBylineView';
import DisclaimerFooter from './components/DisclaimerFooter';
import ErrorBoundary from './components/ErrorBoundary';
import ErrorState from './components/ErrorState';
import IssuePanelView from './components/IssuePanelView';
import LoadingState from './components/LoadingState';
import ProjectPageView from './components/ProjectPageView';

const DEV_MODULES = [
  { key: 'jira:projectPage', label: 'Project page' },
  { key: 'jira:adminPage', label: 'Admin page' },
  { key: 'jira:issuePanel', label: 'Issue panel' },
  { key: 'confluence:contentBylineItem', label: 'Confluence byline' },
];

function resolveModuleType(context) {
  if (!context) {
    return 'jira:projectPage';
  }
  const moduleKey = context.moduleKey;
  const extensionType = context.extension && context.extension.type;

  if (
    moduleKey === 'disclosure-pack-admin-page' ||
    extensionType === 'jira:adminPage'
  ) {
    return 'jira:adminPage';
  }
  if (
    moduleKey === 'disclosure-pack-issue-panel' ||
    extensionType === 'jira:issuePanel'
  ) {
    return 'jira:issuePanel';
  }
  if (
    moduleKey === 'disclosure-pack-confluence-byline' ||
    extensionType === 'confluence:contentBylineItem'
  ) {
    return 'confluence:contentBylineItem';
  }
  return 'jira:projectPage';
}

function App() {
  const [context, setContext] = useState(null);
  const [contextLoading, setContextLoading] = useState(true);
  const [contextError, setContextError] = useState('');
  const [boundaryKey, setBoundaryKey] = useState(0);

  const loadContext = useCallback(() => {
    let active = true;
    setContextLoading(true);
    setContextError('');

    getContext()
      .then((ctx) => {
        if (active) {
          setContext(ctx);
          setContextError('');
        }
      })
      .catch(() => {
        if (active) {
          setContextError('Unable to read Forge context.');
        }
      })
      .finally(() => {
        if (active) {
          setContextLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return loadContext();
  }, [loadContext]);

  const moduleType = resolveModuleType(context);
  const devMode = isBrowserDevMode();
  const demoMode = isDemoPresentationMode();

  const renderModuleView = () => {
    if (contextLoading) {
      return (
        <main id="main-content" tabIndex={-1}>
          <LoadingState label="Loading Disclosure Pack..." rows={4} />
        </main>
      );
    }

    if (contextError && !context) {
      return (
        <main id="main-content" tabIndex={-1}>
          <ErrorState
            title="Unable to initialize Disclosure Pack"
            message={contextError}
            onRetry={loadContext}
          />
        </main>
      );
    }

    switch (moduleType) {
      case 'jira:adminPage':
        return <AdminPageView context={context} />;
      case 'jira:issuePanel':
        return <IssuePanelView context={context} />;
      case 'confluence:contentBylineItem':
        return <ConfluenceBylineView context={context} />;
      case 'jira:projectPage':
      default:
        return <ProjectPageView context={context} demoMode={demoMode} />;
    }
  };

  return (
    <div className="dp-app">
      <a className="dp-skip-link" href="#main-content">
        Skip to main content
      </a>

      {devMode && (
        <div className="dp-dev-bar" aria-label="Browser dev mode module switcher">
          <span className="dp-dev-status">
            <span className="dp-badge dp-badge--dev">Dev mode (mock data)</span>{' '}
            <span>
              {moduleType}
              {demoMode ? ' (demo=1)' : ''}
            </span>
          </span>
          <span className="dp-dev-links">
            {DEV_MODULES.map((mod) => (
              <a
                key={mod.key}
                href={`?module=${encodeURIComponent(mod.key)}${demoMode ? '&demo=1' : ''}`}
                aria-current={moduleType === mod.key ? 'true' : undefined}
              >
                {mod.label}
              </a>
            ))}
          </span>
        </div>
      )}

      <ErrorBoundary
        key={boundaryKey}
        onReset={() => setBoundaryKey((prev) => prev + 1)}
      >
        {renderModuleView()}
      </ErrorBoundary>

      <DisclaimerFooter />
    </div>
  );
}

export default App;
