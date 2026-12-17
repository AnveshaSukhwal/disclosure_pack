import React from 'react';

function BarChart({ title, items, defaultColor = '#0c66e4' }) {
  const safeItems = Array.isArray(items) ? items : [];
  const maxValue = Math.max(
    1,
    ...safeItems.map((item) => (typeof item.value === 'number' ? item.value : 0))
  );

  const rowHeight = 36;
  const topPadding = 10;
  const bottomPadding = 10;
  const svgWidth = 640;
  const labelWidth = 190;
  const barAreaWidth = 370;
  const valueX = labelWidth + barAreaWidth + 16;
  const svgHeight = Math.max(
    60,
    topPadding + safeItems.length * rowHeight + bottomPadding
  );

  const summaryText = safeItems
    .map((item) => `${item.label}: ${item.value}`)
    .join(', ');

  return (
    <section className="dp-chart-card">
      <h3>{title}</h3>
      {safeItems.length === 0 ? (
        <p className="dp-muted">No sample data available.</p>
      ) : (
        <>
          <svg
            className="dp-bar-chart"
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            role="img"
            aria-label={`${title}: ${summaryText}`}
          >
            <title>{`${title} — ${summaryText}`}</title>
            {safeItems.map((item, index) => {
              const value = typeof item.value === 'number' ? item.value : 0;
              const y = topPadding + index * rowHeight;
              const barWidth = Math.round((value / maxValue) * barAreaWidth);
              const barColor = item.color || defaultColor;

              return (
                <g key={item.label} transform={`translate(0, ${y})`}>
                  <text
                    x={0}
                    y={18}
                    fill="#172b4d"
                    fontSize="13"
                    fontFamily="Arial, sans-serif"
                  >
                    {item.label}
                  </text>
                  <rect
                    x={labelWidth}
                    y={4}
                    width={barAreaWidth}
                    height={20}
                    rx={4}
                    fill="#f1f2f4"
                  />
                  {barWidth > 0 && (
                    <rect
                      x={labelWidth}
                      y={4}
                      width={barWidth}
                      height={20}
                      rx={4}
                      fill={barColor}
                    />
                  )}
                  <text
                    x={valueX}
                    y={19}
                    fill="#44546f"
                    fontSize="13"
                    fontWeight="bold"
                    fontFamily="Arial, sans-serif"
                  >
                    {value}
                  </text>
                </g>
              );
            })}
          </svg>

          <table className="dp-sr-only">
            <caption>{title}</caption>
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col">Count</th>
              </tr>
            </thead>
            <tbody>
              {safeItems.map((item) => (
                <tr key={item.label}>
                  <td>{item.label}</td>
                  <td>{item.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

export default BarChart;
