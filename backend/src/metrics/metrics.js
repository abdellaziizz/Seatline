// Prometheus metrics (prom-client). Scraped at GET /metrics.
// Naming: seatline_<what>_<unit>, counters end in _total.
import client from "prom-client";
import config from "../config/config.js";

export const register = new client.Registry();
// process CPU, memory, event-loop lag, GC... (prefixed)
client.collectDefaultMetrics({ register, prefix: "seatline_" });

// Upper bounds (seconds) of the latency histogram. GET /api/system/summary
// estimates p95 from the same buckets.
export const LATENCY_BUCKETS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5,
];

export const httpRequestDuration = new client.Histogram({
  name: "seatline_http_request_duration_seconds",
  help: "HTTP request duration in seconds",
  // route = the matched PATTERN (/api/events/:id), never the raw URL:
  // one label value per id would explode the number of time series.
  labelNames: ["method", "route", "status_code"],
  buckets: LATENCY_BUCKETS,
  registers: [register],
});

export const holdsTotal = new client.Counter({
  name: "seatline_holds_total",
  help: "Hold attempts by result (succeeded | conflicted = a seat was taken)",
  labelNames: ["result"],
  registers: [register],
});

export const rateLimitedTotal = new client.Counter({
  name: "seatline_rate_limited_total",
  help: "Requests rejected with 429 by a rate limiter",
  labelNames: ["limiter"],
  registers: [register],
});

export const sweeperReleasedTotal = new client.Counter({
  name: "seatline_sweeper_released_total",
  help: "What the expiry sweeper cleaned up (holds | seats | orders)",
  labelNames: ["kind"],
  registers: [register],
});

export const sweeperRunsTotal = new client.Counter({
  name: "seatline_sweeper_runs_total",
  help: "Sweeper runs by outcome (ok | error)",
  labelNames: ["outcome"],
  registers: [register],
});

export const cacheRequestsTotal = new client.Counter({
  name: "seatline_cache_requests_total",
  help: "Cache lookups by cache and result (hit | miss)",
  labelNames: ["cache", "result"],
  registers: [register],
});

// Pre-create the label combinations so they show up as 0 before the first
// event (a missing series and a zero look different in Prometheus).
for (const result of ["succeeded", "conflicted"]) holdsTotal.inc({ result }, 0);
for (const kind of ["holds", "seats", "orders"]) {
  sweeperReleasedTotal.inc({ kind }, 0);
}

// Express middleware: time every request (except the scrape itself).
//
// Route label = req.baseUrl + req.route.path, read at the moment the route
// MATCHES. By 'finish' it is too late: when a handler calls next(err) the
// request leaves the router and Express resets req.baseUrl to "" (we would
// record "/:id" instead of "/api/events/:id"). So we catch the assignment
// Express makes (req.route = ...) and remember the full pattern there.
// Assumes routers are mounted at FIXED paths (app.use("/api/events", ...)):
// a mount path with a :param would put real ids into req.baseUrl.
export const metricsMiddleware = (req, res, next) => {
  if (req.path === "/metrics") return next();
  const end = httpRequestDuration.startTimer();
  let route;
  let routePattern = "unmatched";
  Object.defineProperty(req, "route", {
    configurable: true,
    enumerable: true,
    get: () => route,
    set(value) {
      route = value;
      // "/api/events" + "/" -> "/api/events" (no trailing slash)
      routePattern = `${req.baseUrl}${value.path}`.replace(/(.)\/$/, "$1");
    },
  });
  res.on("finish", () => {
    // The 404 catch-all ("/*splat") and unmatched URLs share ONE label, so
    // random paths can't create new time series.
    const label = routePattern.includes("*") ? "unmatched" : routePattern;
    end({ method: req.method, route: label, status_code: res.statusCode });
  });
  return next();
};

// GET /metrics. If METRICS_TOKEN is set, require "Authorization: Bearer <it>"
// (metrics reveal traffic and internals; don't expose them publicly).
export const metricsHandler = async (req, res) => {
  if (
    config.metricsToken &&
    req.headers.authorization !== `Bearer ${config.metricsToken}`
  ) {
    return res.status(401).json({ status: "fail", code: "UNAUTHENTICATED" });
  }
  res.set("Content-Type", register.contentType);
  return res.send(await register.metrics());
};
