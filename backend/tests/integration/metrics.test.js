// Day 11: Prometheus metrics at GET /metrics.
// Counters are process-global, so every test measures a DIFFERENCE
// (value after - value before) instead of an absolute number.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import holdSweeper from "../../src/jobs/holdSweeper.js";
import config from "../../src/config/config.js";
import { holdsTotal, sweeperReleasedTotal } from "../../src/metrics/metrics.js";
import {
  createScenario,
  createCustomer,
  expireHold,
} from "../helpers/scenario.js";
import api from "../helpers/api.js";

let testDatabase;
let pool;

const valueOf = async (metric, labels) => {
  const { values } = await metric.get();
  const match = values.find((v) =>
    Object.entries(labels).every(([k, val]) => v.labels[k] === val),
  );
  return match?.value ?? 0;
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
  config.metricsToken = undefined;
});

describe("GET /metrics", () => {
  it("returns the Prometheus text format with default and app metrics", async () => {
    const res = await api().get("/metrics");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/plain/);
    expect(res.text).toContain("seatline_process_cpu_user_seconds_total");
    expect(res.text).toContain("# TYPE seatline_holds_total counter");
    // pre-created at 0, so dashboards see the series before the first hold
    expect(res.text).toMatch(/seatline_holds_total\{result="conflicted"\} \d+/);
  });

  it("records request duration labelled by the route PATTERN, not the URL", async () => {
    await api().get("/api/events/999999");
    await api().get("/does-not-exist-12345");
    const res = await api().get("/metrics");

    expect(res.text).toMatch(
      /seatline_http_request_duration_seconds_count\{method="GET",route="\/api\/events\/:id",status_code="\d{3}"\} \d+/,
    );
    // check the route LABELS (a metric value like 0.0999999 may contain digits)
    expect(res.text).not.toMatch(/route="[^"]*999999/);
    expect(res.text).not.toMatch(/route="[^"]*does-not-exist/);
    expect(res.text).toContain('route="unmatched"');
  });

  it("requires the bearer token when METRICS_TOKEN is set", async () => {
    config.metricsToken = "scrape-secret";

    const noToken = await api().get("/metrics");
    const wrong = await api()
      .get("/metrics")
      .set("Authorization", "Bearer nope");
    const right = await api()
      .get("/metrics")
      .set("Authorization", "Bearer scrape-secret");

    expect(noToken.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(right.status).toBe(200);
  });
});

describe("business counters", () => {
  it("counts holds as succeeded and conflicted", async () => {
    const succeeded = await valueOf(holdsTotal, { result: "succeeded" });
    const conflicted = await valueOf(holdsTotal, { result: "conflicted" });

    // createScenario makes one successful hold on seats 1-3
    const { eventId } = await createScenario(pool, { seatIds: [1, 2, 3] });
    const other = await createCustomer(pool);
    const res = await api()
      .post(`/api/events/${eventId}/holds`)
      .set("Authorization", `Bearer ${other.token}`)
      .send({ seatIds: [3, 4] });

    expect(res.status).toBe(409);
    expect(await valueOf(holdsTotal, { result: "succeeded" })).toBe(
      succeeded + 1,
    );
    expect(await valueOf(holdsTotal, { result: "conflicted" })).toBe(
      conflicted + 1,
    );
  });

  it("counts what the sweeper released", async () => {
    const holds = await valueOf(sweeperReleasedTotal, { kind: "holds" });
    const seats = await valueOf(sweeperReleasedTotal, { kind: "seats" });

    const { holdId } = await createScenario(pool, { seatIds: [1, 2, 3] });
    await expireHold(pool, holdId);
    await holdSweeper.sweepExpiredHolds();

    expect(await valueOf(sweeperReleasedTotal, { kind: "holds" })).toBe(
      holds + 1,
    );
    expect(await valueOf(sweeperReleasedTotal, { kind: "seats" })).toBe(
      seats + 3,
    );
  });
});
