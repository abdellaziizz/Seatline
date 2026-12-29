// GET /api/system/summary: safe totals for the public dashboard (decision 46).
// Counters are process-global, so tests compare a value BEFORE and AFTER.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import { estimateQuantile } from "../../src/service/systemService.js";
import {
  createScenario,
  createCustomer,
  holdSeatsViaApi,
  expireHold,
} from "../helpers/scenario.js";
import api from "../helpers/api.js";

let testDatabase;
let pool;

const summary = async () => {
  const res = await api().get("/api/system/summary");
  expect(res.status).toBe(200);
  return res.body.data;
};

beforeAll(async () => {
  testDatabase = await startTestDatabase();
  pool = testDatabase.pool;
});
afterAll(async () => {
  await stopTestDatabase(testDatabase);
});
beforeEach(async () => {
  await resetDatabase(pool);
});

describe("GET /api/system/summary", () => {
  it("is public, never cached, and has only the safe totals", async () => {
    const res = await api().get("/api/system/summary");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const data = res.body.data;
    expect(Object.keys(data).sort()).toEqual(
      ["cache", "holds", "latency", "rateLimited", "requests"].sort(),
    );
    expect(Object.keys(data.requests).sort()).toEqual(
      ["serverErrorRate", "serverErrors", "total"].sort(),
    );
    expect(Object.keys(data.cache).sort()).toEqual(
      ["hitRate", "hits", "misses"].sort(),
    );
    expect(Object.keys(data.holds).sort()).toEqual(
      ["active", "conflicted", "succeeded"].sort(),
    );
    // cumulative buckets in ms, the last one is +Inf (null)
    const bounds = data.latency.buckets.map((b) => b.leMs);
    expect(bounds).toEqual([
      5,
      10,
      25,
      50,
      100,
      250,
      500,
      1000,
      2500,
      5000,
      null,
    ]);
    // nothing from /metrics leaks: no routes, label names or process data
    expect(res.text).not.toMatch(/route|status_code|seatline_|process_/);
  });

  it("counts API requests, but not its own polling or /health", async () => {
    const before = await summary();
    await api().get("/health");
    await api().get("/api/system/summary");
    const unchanged = await summary();

    await api().get("/api/events");
    await api().get(`/api/events/${crypto.randomUUID()}`); // 404
    const after = await summary();

    expect(unchanged.requests.total).toBe(before.requests.total);
    expect(after.requests.total).toBe(before.requests.total + 2);
    expect(after.latency.buckets.at(-1).count).toBe(after.requests.total);
    expect(after.latency.p95Ms).toBeGreaterThan(0);
    expect(after.requests.serverErrors).toBe(0);
    expect(after.requests.serverErrorRate).toBe(0);
  });

  it("counts holds won and lost, and ACTIVE holds with lazy expiry", async () => {
    const before = await summary();
    const { eventId, holdId } = await createScenario(pool, {
      seatIds: [1, 2],
    });
    const rival = await createCustomer(pool);
    await expect(holdSeatsViaApi(rival.token, eventId, [2])).rejects.toThrow(
      /409/,
    );
    const during = await summary();

    await expireHold(pool, holdId); // the sweeper has NOT run
    const expired = await summary();

    expect(during.holds.succeeded).toBe(before.holds.succeeded + 1);
    expect(during.holds.conflicted).toBe(before.holds.conflicted + 1);
    expect(during.holds.active).toBe(1);
    expect(expired.holds.active).toBe(0);
  });
});

describe("estimateQuantile (Prometheus histogram_quantile)", () => {
  const cumulative = (pairs) => pairs.map(([le, count]) => ({ le, count }));

  it("interpolates inside the bucket that holds the rank", () => {
    // 100 requests: 50 under 10 ms, 100 under 50 ms -> rank 95 is in (10, 50]
    const buckets = cumulative([
      [0.01, 50],
      [0.05, 100],
      [Infinity, 100],
    ]);
    expect(estimateQuantile(buckets, 0.95)).toBeCloseTo(
      0.01 + 0.04 * (45 / 50),
    );
  });

  it("no requests: null; rank in +Inf: the highest finite bound", () => {
    expect(
      estimateQuantile(
        cumulative([
          [0.01, 0],
          [Infinity, 0],
        ]),
        0.95,
      ),
    ).toBe(null);
    expect(
      estimateQuantile(
        cumulative([
          [0.01, 1],
          [5, 1],
          [Infinity, 100],
        ]),
        0.95,
      ),
    ).toBe(5);
  });
});
