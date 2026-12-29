// Flash-sale load test (Day 12): one command, nothing to set up by hand.
//   npm run load:test                        (needs Docker and k6)
//   npm run load:test -- --seats 100 --buyers 1200 --pool 20
//   npm run load:test -- --live              (watch the k6 dashboard at
//                                             http://127.0.0.1:5665 while it runs)
//
// 1. Start throwaway Postgres 18 + Redis 8 (Testcontainers), run the REAL
//    migrations.
// 2. Start the REAL API (app.js, sweeper, cache, rate limiter, fake payment
//    provider with async signed webhooks) on a free local port.
// 3. Seed one on-sale event with N seats and M + 1 users (M buyers, 1 bot),
//    and sign one JWT per user.
// 4. Run k6 (flashSale.k6.js): M buyers fire their hold at the same instant.
// 5. Ask POSTGRES what really happened: seats sold, tickets, duplicates,
//    orders, holds. The k6 counters are the client's view; the database is
//    the truth.
// 6. Write docs/loadtest/run-<buyers>x<seats>.md (results table) and .html
//    (k6 web dashboard export: graphs). Exit code 1 if an invariant failed
//    (correctness) or the latency target (hold p95 < 2 s) was missed.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";

// ---------- options ----------
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const SEATS = Number(arg("seats", process.env.SEATS ?? 100));
const BUYERS = Number(arg("buyers", process.env.BUYERS ?? 1200));
const LIVE = process.argv.includes("--live");
const POOL_MAX = Number(arg("pool", process.env.LOAD_POOL_MAX ?? 20));
if (!(SEATS > 0 && BUYERS >= SEATS)) {
  console.error("need --seats > 0 and --buyers >= --seats");
  process.exit(1);
}

const ROOT = path.resolve(import.meta.dirname, "../..");
const DOCS = path.join(ROOT, "docs");
const RUN_NAME = `run-${BUYERS}x${SEATS}`;
const REPORT_MD = path.join(DOCS, "loadtest", `${RUN_NAME}.md`);
const REPORT_HTML = path.join(DOCS, "loadtest", `${RUN_NAME}.html`);
const HOLD_P95_TARGET_MS = 2000;
const work = fs.mkdtempSync(path.join(os.tmpdir(), "seatline-load-"));
const DATA_FILE = path.join(work, "buyers.json");
const SUMMARY_FILE = path.join(work, "summary.json");

const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
const PORT = await freePort();
const BASE_URL = `http://127.0.0.1:${PORT}`;

// config.js validates the env at import time, so set it BEFORE importing the
// app. NODE_ENV=development turns on the fake provider's webhook delivery.
// dotenv never overrides variables that are already set.
Object.assign(process.env, {
  NODE_ENV: "development",
  PORT: String(PORT),
  APP_URL: BASE_URL,
  LOG_LEVEL: "error", // 1,000s of 409s would flood the terminal as warnings
  JWT_SECRET: "load-test-secret-load-test-secret-0000000",
  WEBHOOK_SECRET: "c".repeat(64),
  HOLD_RATE_LIMIT: "10",
  HOLD_RATE_WINDOW_SECONDS: "60",
  SWEEP_INTERVAL_MS: "5000",
  METRICS_TOKEN: "",
  DB_HOST: "db-not-injected.invalid",
  DB_PORT: "5432",
  DB_USER: "x",
  DB_PASSWORD: "x",
  DB_NAME: "x",
  REDIS_HOST: "redis-not-injected.invalid",
  REDIS_PORT: "6379",
});

const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
const { RedisContainer } = await import("@testcontainers/redis");
const pg = (await import("pg")).default;
const Redis = (await import("ioredis")).default;
const jwt = (await import("jsonwebtoken")).default;
const { setPool } = await import("../src/config/db.js");
const { setRedis, prepareClient, REDIS_OPTIONS } =
  await import("../src/config/redis.js");
const { migrateUp } = await import("../src/scripts/migrate.js");
const app = (await import("../src/app.js")).default;
const holdSweeper = (await import("../src/jobs/holdSweeper.js")).default;

const log = (msg) => console.log(`\x1b[36m[load]\x1b[0m ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const run = (cmd, args, env) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: "inherit",
      env: { ...process.env, ...env },
    });
    child.once("error", reject);
    child.once("exit", (code) => resolve(code));
  });
const output = (cmd, args) =>
  new Promise((resolve) => {
    const child = spawn(cmd, args);
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.once("error", () => resolve("unknown"));
    child.once("exit", () => resolve(out.trim()));
  });

log(`${BUYERS} buyers, ${SEATS} seats, pool max ${POOL_MAX}`);
log("starting Postgres 18 + Redis 8 containers...");
const [pgContainer, redisContainer] = await Promise.all([
  new PostgreSqlContainer("postgres:18-alpine").start(),
  new RedisContainer("redis:8-alpine").start(),
]);
const newPool = () =>
  new pg.Pool({
    connectionString: pgContainer.getConnectionUri(),
    max: POOL_MAX,
  });
let pool = newPool();
const redis = prepareClient(
  new Redis(redisContainer.getConnectionUrl(), REDIS_OPTIONS),
);
let server;
let failed = false; // correctness (or a crash)
let sloMissed = false; // latency target only

try {
  await migrateUp(pool);
  await pool.end(); // migration 0002 (random_page_cost) applies to NEW connections
  pool = newPool();
  setPool(pool);
  if (redis.status !== "ready") {
    await new Promise((resolve) => redis.once("ready", resolve));
  }
  setRedis(redis);

  // ---------- seed ----------
  const one = async (sql, params = []) =>
    (await pool.query(sql, params)).rows[0];
  const organiser = await one(
    `INSERT INTO users (role, email, password_hash, display_name)
     VALUES ('organiser', 'organiser@load.test', 'x', 'Organiser') RETURNING id`,
  );
  const event = await one(
    `INSERT INTO events (organiser_id, name, description, venue_name, currency,
                         status, starts_at, on_sale_at)
     VALUES ($1, 'Flash Sale Live', 'k6 load test', 'Cairo Arena', 'EGP',
             'published', now() + interval '7 days', now() - interval '1 minute')
     RETURNING id`,
    [organiser.id],
  );
  // 10 seats per row, rows A, B, C...; one section
  await pool.query(
    `INSERT INTO event_seats (event_id, seat_id, section, row, number, price_minor)
     SELECT $1, n, 'Floor', chr(65 + ((n - 1) / 10)), ((n - 1) % 10) + 1, 50000
     FROM generate_series(1, $2::int) AS n`,
    [event.id, SEATS],
  );
  const { rows: users } = await pool.query(
    `INSERT INTO users (role, email, password_hash, display_name)
     SELECT 'customer', 'buyer' || g || '@load.test', 'x', 'Buyer ' || g
     FROM generate_series(1, $1::int) AS g
     ORDER BY g
     RETURNING id`,
    [BUYERS + 1],
  );
  const tokens = users.map((u) =>
    jwt.sign({ id: u.id, role: "customer" }, process.env.JWT_SECRET, {
      algorithm: "HS256",
      expiresIn: "1h",
    }),
  );
  fs.writeFileSync(DATA_FILE, JSON.stringify(tokens));
  await pool.query("ANALYZE");
  log(`seeded event ${event.id}: ${SEATS} seats, ${users.length} users`);

  // ---------- the real API ----------
  server = await new Promise((resolve) => {
    // backlog 4096: 1,200 simultaneous connects must not overflow the
    // default accept queue (511) and turn into SYN retries.
    const s = app.listen(PORT, "127.0.0.1", 4096, () => resolve(s));
  });
  server.keepAliveTimeout = 65_000;
  holdSweeper.startSweeper(Number(process.env.SWEEP_INTERVAL_MS));
  log(`API listening on ${BASE_URL}`);

  // ---------- k6 ----------
  fs.mkdirSync(path.dirname(REPORT_HTML), { recursive: true });
  if (LIVE) log("live dashboard: http://127.0.0.1:5665");
  const startedAt = new Date();
  // Where is the bottleneck? Sample the API process every 500 ms: event-loop
  // utilisation (1.0 = the single JS thread never idles) and CPU (in cores).
  const peak = { elu: 0, cpu: 0 };
  let lastElu = performance.eventLoopUtilization();
  let lastCpu = process.cpuUsage();
  let lastAt = process.hrtime.bigint();
  const sampler = setInterval(() => {
    const elu = performance.eventLoopUtilization(lastElu);
    const cpu = process.cpuUsage(lastCpu);
    const now = process.hrtime.bigint();
    const wallMicros = Number(now - lastAt) / 1000;
    peak.elu = Math.max(peak.elu, elu.utilization);
    peak.cpu = Math.max(peak.cpu, (cpu.user + cpu.system) / wallMicros);
    lastElu = performance.eventLoopUtilization();
    lastCpu = process.cpuUsage();
    lastAt = now;
  }, 500);
  const k6Code = await run(
    "k6",
    [
      "run",
      "--summary-export",
      SUMMARY_FILE,
      path.join(import.meta.dirname, "flashSale.k6.js"),
    ],
    {
      BASE_URL,
      EVENT_ID: event.id,
      SEATS: String(SEATS),
      BUYERS: String(BUYERS),
      DATA_FILE,
      K6_WEB_DASHBOARD: "true",
      K6_WEB_DASHBOARD_EXPORT: REPORT_HTML,
      K6_WEB_DASHBOARD_PORT: LIVE ? "5665" : "-1",
      K6_WEB_DASHBOARD_PERIOD: "1s",
    },
  );
  clearInterval(sampler);
  const seconds = (Date.now() - startedAt) / 1000;
  log(`k6 finished with exit code ${k6Code}`);
  log(
    `API peak: event loop ${(peak.elu * 100).toFixed(0)}% busy, CPU ${peak.cpu.toFixed(2)} cores`,
  );
  await sleep(3000); // let the last webhooks land

  // ---------- 5. what does POSTGRES say? ----------
  const seats = await one(
    `SELECT COUNT(*) FILTER (WHERE status = 'sold')::int      AS sold,
            COUNT(*) FILTER (WHERE status = 'held')::int      AS held,
            COUNT(*) FILTER (WHERE status = 'available')::int AS available
     FROM event_seats WHERE event_id = $1`,
    [event.id],
  );
  const tickets = await one(
    `SELECT COUNT(*)::int                        AS total,
            COUNT(DISTINCT seat_id)::int         AS distinct_seats,
            COUNT(DISTINCT user_id)::int         AS distinct_buyers
     FROM tickets WHERE event_id = $1`,
    [event.id],
  );
  const duplicates = await one(
    `SELECT COUNT(*)::int AS n FROM (
       SELECT seat_id FROM tickets WHERE event_id = $1
       GROUP BY seat_id HAVING COUNT(*) > 1) d`,
    [event.id],
  );
  const orders = await one(
    `SELECT COUNT(*) FILTER (WHERE status = 'paid')::int AS paid,
            COUNT(*)::int                                AS total,
            COALESCE(SUM(total_minor) FILTER (WHERE status = 'paid'), 0)::bigint AS revenue_minor
     FROM orders WHERE event_id = $1`,
    [event.id],
  );
  const holds = await one(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'converted')::int AS converted
     FROM holds WHERE event_id = $1`,
    [event.id],
  );
  const soldWithoutTicket = await one(
    `SELECT COUNT(*)::int AS n FROM event_seats s
     WHERE s.event_id = $1 AND s.status = 'sold'
       AND NOT EXISTS (SELECT 1 FROM tickets t
                       WHERE t.event_id = s.event_id AND t.seat_id = s.seat_id)`,
    [event.id],
  );
  const metricsText = await (await fetch(`${BASE_URL}/metrics`)).text();
  const metric = (re) => Number(metricsText.match(re)?.[1] ?? NaN);
  const serverHolds = {
    succeeded: metric(/seatline_holds_total\{result="succeeded"\} (\d+)/),
    conflicted: metric(/seatline_holds_total\{result="conflicted"\} (\d+)/),
  };

  // ---------- k6's view ----------
  const summary = JSON.parse(fs.readFileSync(SUMMARY_FILE, "utf8"));
  const m = (name) => summary.metrics[name] ?? {};
  const count = (name) => m(name).count ?? 0;
  const holdLatency = m("http_req_duration{name:hold}");
  const reqs = m("http_reqs");
  const failedReqs = m("http_req_failed");
  const checks = m("checks");
  const ttp = m("time_to_paid");

  const invariants = [
    ["seats sold (Postgres)", seats.sold, SEATS],
    ["tickets issued", tickets.total, SEATS],
    ["seats with more than one ticket", duplicates.n, 0],
    ["sold seats without a ticket", soldWithoutTicket.n, 0],
    ["paid orders", orders.paid, SEATS],
    ["holds created (= winners)", holds.total, SEATS],
    ["holds won (k6: 201)", count("holds_won"), SEATS],
    ["holds lost (k6: 409)", count("holds_lost"), BUYERS - SEATS],
    [
      "unexpected hold responses (5xx, timeouts...)",
      count("holds_unexpected"),
      0,
    ],
    ["failed requests (5xx, network)", failedReqs.passes ?? 0, 0],
    ["server metric holds succeeded", serverHolds.succeeded, SEATS],
    [
      "checkout replays returning the same order",
      count("checkout_replays_same_order"),
      SEATS,
    ],
  ];
  // k6 exits 99 when a threshold fails; the correctness thresholds are
  // re-checked in the table above, so 99 alone is not a correctness failure.
  failed =
    (k6Code !== 0 && k6Code !== 99) ||
    invariants.some(([, got, want]) => got !== want);
  sloMissed = !((holdLatency["p(95)"] ?? Infinity) < HOLD_P95_TARGET_MS);

  // ---------- 6. report ----------
  const ms = (v) => (v === undefined ? "n/a" : `${v.toFixed(1)} ms`);
  const [cpu, k6Version, nodeVersion] = [
    os.cpus()[0]?.model ?? "unknown",
    await output("k6", ["version"]),
    process.version,
  ];
  const pgVersion = (await one("SHOW server_version")).server_version;
  const ok = (got, want) => (got === want ? "✅" : "❌");
  const lines = [
    "# Flash-sale load test (k6)",
    "",
    "> Generated by `npm run load:test`. Do not edit by hand. Rerun it instead.",
    "",
    `**${BUYERS.toLocaleString("en-US")} buyers fire their hold at the same instant for ${SEATS} seats** ` +
      `(${BUYERS / SEATS} buyers per seat). Every winner checks out (sending the same ` +
      "idempotency key twice) and pays through the async, HMAC-signed fake-provider webhook.",
    "",
    `Result: **${seats.sold} seats sold, ${tickets.total} tickets, ${duplicates.n} duplicates**. ` +
      (failed ? "**❌ INVARIANT FAILED**" : "All invariants hold ✅. ") +
      (sloMissed
        ? `Latency target **missed**: hold p95 ${ms(holdLatency["p(95)"])} (target < ${HOLD_P95_TARGET_MS} ms).`
        : `Latency target met: hold p95 ${ms(holdLatency["p(95)"])} (target < ${HOLD_P95_TARGET_MS} ms).`),
    "",
    "## Invariants (checked in Postgres after the run)",
    "",
    "| check | expected | actual | |",
    "|---|---:|---:|:-:|",
    ...invariants.map(
      ([name, got, want]) =>
        `| ${name} | ${want} | ${got} | ${ok(got, want)} |`,
    ),
    "",
    "## Latency and throughput (k6)",
    "",
    "| metric | value |",
    "|---|---:|",
    `| concurrent hold attempts | ${BUYERS.toLocaleString("en-US")} |`,
    `| hold latency p50 / p95 / p99 | ${ms(holdLatency.med)} / ${ms(holdLatency["p(95)"])} / ${ms(holdLatency["p(99)"])} |`,
    `| hold latency max | ${ms(holdLatency.max)} |`,
    `| checkout -> paid (webhook ~2 s) p95 | ${ms(ttp["p(95)"])} |`,
    `| HTTP requests total | ${(reqs.count ?? 0).toLocaleString("en-US")} (${(reqs.rate ?? 0).toFixed(0)}/s) |`,
    `| failed requests (network / 5xx) | ${((failedReqs.value ?? 0) * 100).toFixed(2)}% |`,
    `| k6 checks passed | ${checks.passes ?? 0} / ${(checks.passes ?? 0) + (checks.fails ?? 0)} |`,
    `| bot: 30 holds in a burst -> 429 | ${count("bot_rate_limited")} (limit 10/min per user) |`,
    `| revenue | ${(Number(orders.revenue_minor) / 100).toLocaleString("en-US")} EGP |`,
    `| API event-loop utilisation, peak 0.5 s window | ${(peak.elu * 100).toFixed(0)}% |`,
    `| API process CPU, peak 0.5 s window | ${peak.cpu.toFixed(2)} cores |`,
    `| wall time (k6 run, incl. starting ${BUYERS + 1} VUs) | ${seconds.toFixed(1)} s |`,
    "",
    `Graphs: open [${RUN_NAME}.html](${RUN_NAME}.html) in a browser ` +
      "(k6 web dashboard export).",
    "",
    "## Where is the bottleneck?",
    "",
    `During the burst the API's event loop peaked at **${(peak.elu * 100).toFixed(0)}% busy** ` +
      `(CPU ${peak.cpu.toFixed(2)} cores: one JS thread plus libuv/GC threads). ` +
      (peak.elu > 0.9
        ? "The single Node.js process is saturated: requests queue in Node, not in Postgres. "
        : "The Node.js process is not saturated. ") +
      "Changing the pg pool size (10 / 20 / 50) moves the hold p95 by less than 10%, " +
      "which confirms it (see decision 37). The next step is more API processes " +
      "(`node:cluster` or several containers behind a proxy). That is safe because every " +
      "piece of state lives in Postgres or Redis, never in process memory.",
    "",
    "Hold latency here is mostly **queueing**: all buyers arrive in the same millisecond, " +
      "so the p95 is roughly the time the API needs to drain the whole burst.",
    "",
    "## Why exactly N",
    "",
    "- A hold is one conditional `UPDATE ... WHERE status = 'available' OR (held AND expired)`. " +
      `Postgres row locks serialize the ${BUYERS / SEATS} competitors of each seat, and only the first one ` +
      "matches the `WHERE` clause; the others update 0 rows and get `409 SEATS_UNAVAILABLE`.",
    "- `UNIQUE (event_id, seat_id)` on `tickets` is the last line of defence: even a bug in " +
      "the application could not issue a second ticket for a seat.",
    "- Redis is in the request path (rate limiter, event cache) but never decides who " +
      "gets a seat.",
    "",
    "## Environment",
    "",
    `- Date: ${startedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
    `- CPU: ${cpu}, ${os.cpus().length} threads, ${(os.totalmem() / 2 ** 30).toFixed(0)} GB RAM, ${os.type()} ${os.release()}`,
    `- Node ${nodeVersion} (one process, pg pool max ${POOL_MAX}); PostgreSQL ${pgVersion}; Redis 8 (both in Docker)`,
    `- ${k6Version.split("\n")[0]}, k6 and the API on the same machine (they compete for CPU)`,
    "",
  ];
  fs.writeFileSync(REPORT_MD, lines.join("\n"));
  log(`wrote ${path.relative(ROOT, REPORT_MD)} and ${RUN_NAME}.html`);

  console.log("");
  console.table(
    Object.fromEntries(
      invariants.map(([name, got, want]) => [
        name,
        { expected: want, actual: got, ok: got === want },
      ]),
    ),
  );
  log(
    failed
      ? "\x1b[31mFAILED: see the table above\x1b[0m"
      : sloMissed
        ? `\x1b[33mCORRECT but SLOW: exactly ${SEATS} sold, 0 duplicates; hold p95 ${ms(holdLatency["p(95)"])} >= ${HOLD_P95_TARGET_MS} ms\x1b[0m`
        : `\x1b[32mPASSED: ${BUYERS} concurrent buyers, exactly ${SEATS} seats sold, 0 duplicate tickets\x1b[0m`,
  );
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  holdSweeper.stopSweeper();
  if (server) {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
  await pool.end().catch(() => {});
  await redis.quit().catch(() => {});
  await Promise.all([pgContainer.stop(), redisContainer.stop()]);
  fs.rmSync(work, { recursive: true, force: true });
}
process.exit(failed || sloMissed ? 1 : 0);
