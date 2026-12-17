import React from 'react';

function LoadingState({ label = 'Loading sample data...', rows = 3, compact = false }) {
  const rowItems = Array.from({ length: rows }, (_, idx) => idx);

  return (
    <div
      className={`dp-loading-skeleton ${compact ? 'dp-loading-skeleton--compact' : ''}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <p className="dp-loading-label">{label}</p>
      {rowItems.map((idx) => (
        <div
          key={idx}
          className={`dp-skeleton-bar ${idx === rowItems.length - 1 ? 'dp-skeleton-bar--short' : ''}`}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

export default LoadingState;
