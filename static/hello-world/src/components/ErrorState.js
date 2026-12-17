import React from 'react';

function ErrorState({
  title = 'Unable to load data',
  message = 'Something went wrong while loading this view.',
  onRetry,
  retryLabel = 'Retry',
}) {
  return (
    <div className="dp-state-box dp-state-box--error" role="alert">
      <h3>{title}</h3>
      <p>{message}</p>
      {typeof onRetry === 'function' && (
        <button
          type="button"
          className="dp-btn-primary"
          onClick={onRetry}
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}

export default ErrorState;
