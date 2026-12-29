import { describe, expect, it } from "vitest";
import {
  activeHoldsFor,
  clearAllHolds,
  getHold,
  idempotencyKeyFor,
  loadSelection,
  purgeStaleHolds,
  saveHold,
  saveSelection,
  updateHold,
} from "./holdStorage.js";

const inMinutes = (m) => new Date(Date.now() + m * 60_000).toISOString();
const HOLD = {
  holdId: "h1",
  eventId: "e1",
  seatIds: [1, 2],
  expiresAt: inMinutes(5),
};
const extra = { event: { id: "e1", currency: "EGP" }, seats: [] };

describe("idempotency key per hold", () => {
  it("is created once, saved with the hold, and reused", () => {
    const saved = saveHold(HOLD, extra);
    expect(saved.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(idempotencyKeyFor("h1")).toBe(saved.idempotencyKey);
    // a later update (payment choice, sent mark) keeps the key
    updateHold("h1", { paymentMethod: "fake_ok", sentAt: "now" });
    expect(getHold("h1").idempotencyKey).toBe(saved.idempotencyKey);
    expect(idempotencyKeyFor("h1")).toBe(saved.idempotencyKey);
  });

  it("each hold gets its own key", () => {
    const a = saveHold(HOLD, extra);
    const b = saveHold({ ...HOLD, holdId: "h2" }, extra);
    expect(a.idempotencyKey).not.toBe(b.idempotencyKey);
  });
});

describe("active holds and cleanup", () => {
  it("lists only unexpired (or already sent) holds of the event", () => {
    saveHold(HOLD, extra);
    saveHold({ ...HOLD, holdId: "old", expiresAt: inMinutes(-1) }, extra);
    saveHold({ ...HOLD, holdId: "sent", expiresAt: inMinutes(-1) }, extra);
    updateHold("sent", { sentAt: "x" });
    saveHold({ ...HOLD, holdId: "other", eventId: "e2" }, extra);
    expect(
      activeHoldsFor("e1")
        .map((h) => h.holdId)
        .sort(),
    ).toEqual(["h1", "sent"]);
  });

  it("drops copies older than an hour and clears everything on sign out", () => {
    saveHold(HOLD, extra);
    purgeStaleHolds(Date.now() + 2 * 3600_000);
    expect(getHold("h1")).toBeNull();
    saveHold(HOLD, extra);
    saveSelection("e1", [3]);
    clearAllHolds();
    expect(getHold("h1")).toBeNull();
    expect(loadSelection("e1")).toEqual([]);
  });

  it("keeps a selection per event", () => {
    saveSelection("e1", [3, 4]);
    expect(loadSelection("e1")).toEqual([3, 4]);
    saveSelection("e1", []);
    expect(loadSelection("e1")).toEqual([]);
  });
});
