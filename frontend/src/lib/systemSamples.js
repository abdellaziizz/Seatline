// Charts on the system dashboard are built ONLY from the summaries this page
// has seen since it opened (every 5 s). The API returns totals since it
// started; the difference between two samples is what happened in between.

export const MAX_SAMPLES = 121; // 120 intervals = 10 minutes at 5 s

// Prometheus-style quantile over CUMULATIVE buckets [{ leMs, count }] where
// the last leMs is null (+Inf). Same rule as the backend. null if empty.
export const estimateQuantileMs = (buckets, q) => {
  const total = buckets.at(-1)?.count ?? 0;
  if (total <= 0) return null;
  const rank = q * total;
  let lowerBound = 0;
  let lowerCount = 0;
  for (const { leMs, count } of buckets) {
    if (count >= rank) {
      if (leMs === null) return lowerBound;
      if (count === lowerCount) return leMs;
      return (
        lowerBound +
        ((leMs - lowerBound) * (rank - lowerCount)) / (count - lowerCount)
      );
    }
    lowerBound = leMs;
    lowerCount = count;
  }
  return lowerBound;
};

// Bucket counts of what happened between two samples.
const bucketDelta = (before, after) =>
  after.map((bucket, i) => ({
    leMs: bucket.leMs,
    count: bucket.count - (before[i]?.count ?? 0),
  }));

// One chart point per pair of samples: { at, requestsPerSecond, p95Ms }.
// A counter that went DOWN means the API restarted: no point for that gap.
// p95Ms is null when there were no requests in the interval.
export const toPoints = (samples) => {
  const points = [];
  for (let i = 1; i < samples.length; i += 1) {
    const before = samples[i - 1];
    const after = samples[i];
    const seconds = (after.at - before.at) / 1000;
    const requests =
      after.summary.requests.total - before.summary.requests.total;
    if (seconds <= 0) continue;
    if (requests < 0) {
      points.push({ at: after.at, requestsPerSecond: null, p95Ms: null });
      continue;
    }
    const delta = bucketDelta(
      before.summary.latency.buckets,
      after.summary.latency.buckets,
    );
    points.push({
      at: after.at,
      requestsPerSecond: requests / seconds,
      p95Ms: requests > 0 ? estimateQuantileMs(delta, 0.95) : null,
    });
  }
  return points;
};

export const addSample = (samples, sample) =>
  [...samples, sample].slice(-MAX_SAMPLES);

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
export const formatCount = (n) => (n === null ? "—" : integer.format(n));

// 0.000123 -> "0.01%"; null (no requests yet) -> "—"
export const formatPercent = (ratio, digits = 1) =>
  ratio === null || ratio === undefined
    ? "—"
    : `${(ratio * 100).toFixed(digits)}%`;

export const formatMs = (ms) => {
  if (ms === null || ms === undefined) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;
};

export const formatRate = (perSecond) => {
  if (perSecond === null || perSecond === undefined) return "—";
  const value = perSecond < 10 ? perSecond.toFixed(1) : Math.round(perSecond);
  return `${value} req/s`;
};
