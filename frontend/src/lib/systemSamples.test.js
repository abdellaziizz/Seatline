import { describe, expect, it } from "vitest";
import {
  MAX_SAMPLES,
  addSample,
  estimateQuantileMs,
  formatPercent,
  toPoints,
} from "./systemSamples.js";

const buckets = (pairs) => pairs.map(([leMs, count]) => ({ leMs, count }));
const sample = (at, total, pairs) => ({
  at,
  summary: { requests: { total }, latency: { buckets: buckets(pairs) } },
});

describe("estimateQuantileMs", () => {
  it("interpolates like Prometheus, inside the bucket that holds the rank", () => {
    const b = buckets([
      [10, 50],
      [50, 100],
      [null, 100],
    ]);
    expect(estimateQuantileMs(b, 0.95)).toBeCloseTo(10 + 40 * (45 / 50));
  });

  it("empty: null; rank in +Inf: the highest finite bound", () => {
    expect(
      estimateQuantileMs(
        buckets([
          [10, 0],
          [null, 0],
        ]),
        0.95,
      ),
    ).toBe(null);
    expect(
      estimateQuantileMs(
        buckets([
          [10, 1],
          [5000, 1],
          [null, 100],
        ]),
        0.95,
      ),
    ).toBe(5000);
  });
});

describe("toPoints (charts from the page's own samples)", () => {
  it("req/s and p95 come from the DIFFERENCE between two samples", () => {
    // before: 1,000 slow requests since start. In the next 5 s: 50 fast ones.
    const before = sample(0, 1000, [
      [10, 0],
      [1000, 1000],
      [null, 1000],
    ]);
    const after = sample(5000, 1050, [
      [10, 50],
      [1000, 1050],
      [null, 1050],
    ]);

    const [point] = toPoints([before, after]);

    expect(point.requestsPerSecond).toBe(10);
    // all 50 new requests were under 10 ms: the old slow ones don't count
    expect(point.p95Ms).toBeLessThanOrEqual(10);
  });

  it("no requests in the interval: 0 req/s and no p95 (a gap, not zero)", () => {
    const a = sample(0, 10, [
      [10, 10],
      [null, 10],
    ]);
    const b = sample(5000, 10, [
      [10, 10],
      [null, 10],
    ]);
    expect(toPoints([a, b])).toEqual([
      { at: 5000, requestsPerSecond: 0, p95Ms: null },
    ]);
  });

  it("a counter that went down (API restarted) gives a gap", () => {
    const a = sample(0, 500, [
      [10, 500],
      [null, 500],
    ]);
    const b = sample(5000, 3, [
      [10, 3],
      [null, 3],
    ]);
    expect(toPoints([a, b])[0]).toMatchObject({
      requestsPerSecond: null,
      p95Ms: null,
    });
  });

  it("keeps at most MAX_SAMPLES, dropping the oldest", () => {
    let list = [];
    for (let i = 0; i < MAX_SAMPLES + 5; i += 1) list = addSample(list, i);
    expect(list).toHaveLength(MAX_SAMPLES);
    expect(list[0]).toBe(5);
  });

  it("formatPercent: null means 'no data yet'", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(0.0016, 2)).toBe("0.16%");
  });
});
