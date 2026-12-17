import React from 'react';

function EmptyState({ title, description, actionLabel, onAction }) {
  return (
    <div className="dp-state-box dp-state-box--empty" role="status">
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {actionLabel && typeof onAction === 'function' && (
        <button
          type="button"
          className="dp-btn-secondary"
          onClick={onAction}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export default EmptyState;
