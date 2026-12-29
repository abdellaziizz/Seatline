import { describe, expect, it } from "vitest";
import { RECORDED_RUN, buildReplay, seatOfBuyer } from "./loadtest.js";

describe("concurrency replay", () => {
  it("exactly one winner per seat: 100 sold, 1,100 rejected, no duplicates", () => {
    const { order, won } = buildReplay();
    const winners = won
      .map((w, buyer) => (w ? seatOfBuyer(buyer) : null))
      .filter((seat) => seat !== null);

    expect(order).toHaveLength(RECORDED_RUN.buyers);
    expect(new Set(order).size).toBe(RECORDED_RUN.buyers);
    expect(winners).toHaveLength(RECORDED_RUN.sold);
    expect(new Set(winners).size).toBe(RECORDED_RUN.seats);
  });

  it("the first buyer of each seat in the answer order wins", () => {
    const { order, won } = buildReplay();
    const seen = new Set();
    for (const buyer of order) {
      const seat = seatOfBuyer(buyer);
      expect(won[buyer]).toBe(!seen.has(seat));
      seen.add(seat);
    }
  });

  it("is the same every time (seeded)", () => {
    expect(buildReplay().order).toEqual(buildReplay().order);
  });
});
