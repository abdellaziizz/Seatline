import { describe, expect, it } from "vitest";
import { formatClock, isFuture } from "./dates.js";
import { shortId } from "./ids.js";
import { eventImage, EVENT_IMAGES } from "./eventImage.js";

describe("dates and small helpers", () => {
  it("formats a countdown clock", () => {
    expect(formatClock(300)).toBe("05:00");
    expect(formatClock(61)).toBe("01:01");
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(-5)).toBe("00:00");
  });

  it("isFuture", () => {
    expect(isFuture(new Date(Date.now() + 60_000).toISOString())).toBe(true);
    expect(isFuture(new Date(Date.now() - 60_000).toISOString())).toBe(false);
    expect(isFuture("not a date")).toBe(false);
  });

  it("shortId uses the random END of a uuidv7, not the timestamp start", () => {
    expect(shortId("0190a1b2-0000-7000-8000-00000000abcd")).toBe("0000ABCD");
  });

  it("an event always gets the same picture", () => {
    const id = "0190a1b2-0000-7000-8000-00000000e001";
    expect(eventImage(id)).toBe(eventImage(id));
    expect(EVENT_IMAGES).toContain(eventImage(id));
  });
});
