import { describe, expect, it } from "vitest";
import {
  compareRows,
  groupSeats,
  joinLabels,
  seatLongLabel,
  seatShortLabel,
} from "./seats.js";

const seat = (
  seat_id,
  section,
  row,
  number,
  status = "available",
  price_minor = 100,
) => ({
  seat_id,
  section,
  row,
  number,
  status,
  price_minor,
});

describe("row sorting", () => {
  it("sorts by length, then A-Z (the API puts AA before B)", () => {
    expect(["AA", "B", "A", "AB", "Z", "C"].sort(compareRows)).toEqual([
      "A",
      "B",
      "C",
      "Z",
      "AA",
      "AB",
    ]);
  });
});

describe("seat grouping", () => {
  const seats = [
    // API order: by section name, then row as TEXT
    seat(30, "Balcony", "A", 2, "sold", 5000),
    seat(29, "Balcony", "A", 1, "available", 5000),
    seat(3, "VIP", "AA", 1),
    seat(2, "VIP", "B", 1, "held"),
    seat(1, "VIP", "A", 1),
  ];

  it("keeps sections in order of their lowest seat_id", () => {
    expect(groupSeats(seats).map((s) => s.name)).toEqual(["VIP", "Balcony"]);
  });

  it("sorts rows (A, B, AA) and seats by number, with counts and price", () => {
    const [vip, balcony] = groupSeats(seats);
    expect(vip.rows.map((r) => r.name)).toEqual(["A", "B", "AA"]);
    expect(vip.total).toBe(3);
    expect(vip.available).toBe(2);
    expect(vip.rowLabel).toBe("Rows A–AA");
    expect(balcony.rows[0].seats.map((s) => s.number)).toEqual([1, 2]);
    expect(balcony.priceMin).toBe(5000);
    expect(balcony.rowLabel).toBe("Row A");
  });

  it("returns nothing for no seats", () => {
    expect(groupSeats([])).toEqual([]);
  });
});

describe("seat labels", () => {
  it("label = section + row + number (rows repeat per section)", () => {
    expect(seatShortLabel(seat(7, "VIP", "C", 7))).toBe("VIP C7");
    expect(seatLongLabel(seat(7, "VIP", "C", 7))).toBe("VIP, row C, seat 7");
  });

  it("joins labels for a sentence", () => {
    expect(joinLabels(["VIP C7"])).toBe("VIP C7");
    expect(joinLabels(["VIP C7", "VIP C8"])).toBe("VIP C7 and VIP C8");
    expect(joinLabels(["A1", "A2", "A3"])).toBe("A1, A2 and A3");
  });
});
