// GET /api/system/summary: a few SAFE totals for the public system dashboard,
// read from the prom-client registry in this process (decision 46).
// Never the /metrics text: no label values, no process internals, no token.
import {
  LATENCY_BUCKETS,
  cacheRequestsTotal,
  holdsTotal,
  httpRequestDuration,
  rateLimitedTotal,
} from "../metrics/metrics.js";
import systemRepository from "../repositories/systemRepository.js";

// The dashboard itself polls these routes every few seconds. They are left out
// of the request totals, so an open dashboard doesn't measure itself.
export const EXCLUDED_ROUTES = new Set(["/api/system/summary", "/health"]);

const ratio = (part, whole) => (whole > 0 ? part / whole : null);
const sumValues = (values, filter = () => true) =>
  values.filter(filter).reduce((total, v) => total + v.value, 0);

// Prometheus-style histogram_quantile over CUMULATIVE buckets
// [{ le: seconds | Infinity, count }], sorted by le. Linear interpolation
// inside the bucket that holds the rank. If the rank falls in +Inf, the
// answer is the highest finite bound (we can't know more). null if empty.
export const estimateQuantile = (buckets, q) => {
  const total = buckets.at(-1)?.count ?? 0;
  if (total === 0) return null;
  const rank = q * total;
  let lowerBound = 0;
  let lowerCount = 0;
  for (const { le, count } of buckets) {
    if (count >= rank) {
      if (le === Infinity) return lowerBound;
      if (count === lowerCount) return le;
      return (
        lowerBound +
        ((le - lowerBound) * (rank - lowerCount)) / (count - lowerCount)
      );
    }
    lowerBound = le;
    lowerCount = count;
  }
  return lowerBound;
};

// Sum the request histogram over every method / route / status, except the
// excluded routes. Returns cumulative buckets, the total and the 5xx count.
const readRequests = async () => {
  const { values } = await httpRequestDuration.get();
  const counted = values.filter((v) => !EXCLUDED_ROUTES.has(v.labels.route));

  const byBound = new Map(LATENCY_BUCKETS.map((le) => [le, 0]));
  byBound.set(Infinity, 0);
  let total = 0;
  let serverErrors = 0;
  for (const v of counted) {
    if (v.metricName.endsWith("_bucket")) {
      const le = v.labels.le === "+Inf" ? Infinity : Number(v.labels.le);
      if (byBound.has(le)) byBound.set(le, byBound.get(le) + v.value);
    } else if (v.metricName.endsWith("_count")) {
      total += v.value;
      if (Number(v.labels.status_code) >= 500) serverErrors += v.value;
    }
  }
  const buckets = [...byBound].map(([le, count]) => ({ le, count }));
  return { buckets, total, serverErrors };
};

const getSummary = async () => {
  const [requests, holds, cache, rateLimited, activeHolds] = await Promise.all([
    readRequests(),
    holdsTotal.get(),
    cacheRequestsTotal.get(),
    rateLimitedTotal.get(),
    systemRepository.countActiveHolds(),
  ]);

  const p95 = estimateQuantile(requests.buckets, 0.95);
  const hits = sumValues(cache.values, (v) => v.labels.result === "hit");
  const misses = sumValues(cache.values, (v) => v.labels.result === "miss");
  const holdsWith = (result) =>
    sumValues(holds.values, (v) => v.labels.result === result);

  return {
    requests: {
      total: requests.total,
      serverErrors: requests.serverErrors,
      serverErrorRate: ratio(requests.serverErrors, requests.total),
    },
    latency: {
      p95Ms: p95 === null ? null : Math.round(p95 * 10000) / 10,
      // Cumulative counts per upper bound in ms; null = +Inf. Lets the
      // dashboard estimate p95 between two of its own samples.
      buckets: requests.buckets.map(({ le, count }) => ({
        leMs: le === Infinity ? null : Math.round(le * 1000),
        count,
      })),
    },
    cache: { hits, misses, hitRate: ratio(hits, hits + misses) },
    holds: {
      succeeded: holdsWith("succeeded"),
      conflicted: holdsWith("conflicted"),
      active: activeHolds,
    },
    rateLimited: sumValues(rateLimited.values),
  };
};

export default { getSummary };
