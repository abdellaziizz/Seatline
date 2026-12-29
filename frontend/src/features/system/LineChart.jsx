// A small SVG line chart. Token colors only (stroke-primary, ...), so it is
// right in both themes. null values leave a gap instead of drawing zero.
const WIDTH = 560;
const HEIGHT = 180;
const LEFT = 44; // room for the y labels (numbers only: the unit is in the title)
const RIGHT = 8;
const TOP = 10;
const BOTTOM = 24;

// 0, 1, 2, 5, 10, 20, 50 ... >= max, so the grid lines are round numbers.
const niceMax = (max) => {
  if (!(max > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 5, 10].find((s) => s * power >= max);
  return step * power;
};

const tick = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export default function LineChart({ points, formatValue, label, emptyText }) {
  const values = points.map((p) => p.value).filter((v) => v !== null);
  if (points.length === 0 || values.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded border border-dashed border-outline-variant px-4 text-center font-body text-body-sm text-on-surface-variant">
        {emptyText}
      </div>
    );
  }

  const max = niceMax(Math.max(...values));
  const first = points[0].at;
  const span = Math.max(points.at(-1).at - first, 1);
  const x = (at) => LEFT + ((at - first) / span) * (WIDTH - LEFT - RIGHT);
  const y = (v) => TOP + (1 - v / max) * (HEIGHT - TOP - BOTTOM);

  // Split into segments at every null.
  const segments = [];
  let current = [];
  for (const point of points) {
    if (point.value === null) {
      if (current.length) segments.push(current);
      current = [];
    } else {
      current.push(point);
    }
  }
  if (current.length) segments.push(current);

  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const latest = [...points].reverse().find((p) => p.value !== null);

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={`${label}: latest ${formatValue(latest.value)}, highest ${formatValue(Math.max(...values))}, over ${points.length} samples`}
    >
      {grid.map((v) => (
        <g key={v}>
          <line
            x1={LEFT}
            x2={WIDTH - RIGHT}
            y1={y(v)}
            y2={y(v)}
            className="stroke-outline-variant"
            strokeWidth="1"
          />
          <text
            x={LEFT - 8}
            y={y(v) + 4}
            textAnchor="end"
            className="fill-on-surface-variant font-mono"
            fontSize="11"
          >
            {tick.format(v)}
          </text>
        </g>
      ))}
      {segments.map((segment) =>
        segment.length === 1 ? (
          <circle
            key={segment[0].at}
            cx={x(segment[0].at)}
            cy={y(segment[0].value)}
            r="3"
            className="fill-primary"
          />
        ) : (
          <polyline
            key={segment[0].at}
            points={segment.map((p) => `${x(p.at)},${y(p.value)}`).join(" ")}
            fill="none"
            className="stroke-primary"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ),
      )}
      <text
        x={LEFT}
        y={HEIGHT - 6}
        className="fill-on-surface-variant font-mono"
        fontSize="11"
      >
        {span < 120_000
          ? `${Math.round(span / 1000)} s ago`
          : `${Math.round(span / 60_000)} min ago`}
      </text>
      <text
        x={WIDTH - RIGHT}
        y={HEIGHT - 6}
        textAnchor="end"
        className="fill-on-surface-variant font-mono"
        fontSize="11"
      >
        now
      </text>
    </svg>
  );
}
