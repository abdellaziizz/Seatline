import { describe, expect, it } from "vitest";
import { formatMoney as format, minorDigits, sumMinor } from "./money.js";

// Intl puts a no-break space between the code and the number ("EGP 150.00"
// never wraps); compare with a normal space here.
const formatMoney = (...args) => format(...args).replace(/\u00a0/g, " ");

describe("money (integers in minor units)", () => {
  it("formats in the given currency, never a hard-coded $", () => {
    expect(formatMoney(15000, "EGP")).toBe("EGP 150.00");
    expect(formatMoney(15000, "USD")).toBe("$150.00");
    expect(formatMoney(0, "EGP")).toBe("EGP 0.00");
  });

  it("respects the currency's minor digits", () => {
    expect(minorDigits("EGP")).toBe(2);
    expect(minorDigits("JPY")).toBe(0);
    expect(minorDigits("KWD")).toBe(3);
    expect(formatMoney(1500, "JPY")).toBe("¥1,500");
    expect(formatMoney(1500, "KWD")).toBe("KWD 1.500");
  });

  it("adds integers, so there is no floating point drift", () => {
    // 0.1 + 0.2 style problems cannot happen on integers
    expect(sumMinor([10, 20])).toBe(30);
    expect(formatMoney(sumMinor([1999, 1999, 1999]), "EGP")).toBe("EGP 59.97");
  });

  it("returns an empty string for a missing amount or currency", () => {
    expect(formatMoney(undefined, "EGP")).toBe("");
    expect(formatMoney(100, "")).toBe("");
  });
});
