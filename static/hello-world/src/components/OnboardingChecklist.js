import React from 'react';

function OnboardingChecklist({
  steps,
  dismissed,
  onDismiss,
  onReopen,
  onNavigate,
}) {
  if (!Array.isArray(steps) || steps.length === 0) {
    return null;
  }

  const completedCount = steps.filter((step) => step.completed).length;

  if (dismissed) {
    return (
      <div className="dp-checklist-collapsed">
        <span>
          Setup checklist hidden ({completedCount} of {steps.length} complete).
        </span>
        <button
          type="button"
          className="dp-link-btn"
          onClick={onReopen}
        >
          Show setup checklist
        </button>
      </div>
    );
  }

  return (
    <section
      className="dp-onboarding"
      aria-labelledby="onboarding-checklist-title"
    >
      <div className="dp-onboarding-header">
        <div>
          <h3 id="onboarding-checklist-title">Release readiness checklist</h3>
          <p className="dp-muted">
            {completedCount} of {steps.length} setup steps complete for this
            workspace.
          </p>
        </div>
        <button
          type="button"
          className="dp-btn-secondary"
          onClick={onDismiss}
          aria-label="Dismiss release readiness checklist"
        >
          Dismiss
        </button>
      </div>

      <ol className="dp-checklist">
        {steps.map((step) => (
          <li
            key={step.id}
            className={`dp-checklist-item ${
              step.completed ? 'dp-checklist-item--done' : ''
            }`}
          >
            <div className="dp-checklist-main">
              <span
                className={`dp-badge ${
                  step.completed ? 'dp-status--resolved' : 'dp-status--open'
                }`}
              >
                <span aria-hidden="true">{step.completed ? '✓ ' : '○ '}</span>
                {step.completed ? 'Done' : 'Next'}
              </span>
              <div>
                <strong>{step.title}</strong>
                <div className="dp-field-hint">{step.description}</div>
              </div>
            </div>

            {step.targetScreen && typeof onNavigate === 'function' && (
              <button
                type="button"
                className="dp-btn-secondary"
                onClick={() => onNavigate(step.targetScreen)}
              >
                {step.actionLabel}
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

export default OnboardingChecklist;
