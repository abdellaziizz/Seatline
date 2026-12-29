import { describe, expect, it } from "vitest";
import {
  emptySection,
  eventToForm,
  hasErrors,
  isoToLocalInput,
  localInputToIso,
  minorToInput,
  parsePrice,
  rowLabel,
  toCreateBody,
  toPatchBody,
  validateEventForm,
} from "./eventForm.js";

const inDays = (d) =>
  isoToLocalInput(new Date(Date.now() + d * 86_400_000).toISOString());
const valid = () => ({
  name: "Jazz Night",
  description: "",
  venueName: "Cairo Opera House",
  currency: "EGP",
  startsAt: inDays(10),
  onSaleAt: inDays(1),
  sections: [{ name: "VIP", rows: "10", seatsPerRow: "20", price: "500" }],
});

describe("price input (major units -> minor integer)", () => {
  it("parses with string arithmetic", () => {
    expect(parsePrice("150", "EGP")).toBe(15000);
    expect(parsePrice("150.5", "EGP")).toBe(15050);
    expect(parsePrice("0.1", "EGP")).toBe(10);
    expect(parsePrice("1500", "JPY")).toBe(1500);
    expect(parsePrice("1.5", "JPY")).toBeNull();
    expect(parsePrice("150.555", "EGP")).toBeNull();
    expect(parsePrice("-1", "EGP")).toBeNull();
    expect(parsePrice("", "EGP")).toBeNull();
    expect(parsePrice("abc", "EGP")).toBeNull();
  });
  it("formats back for the edit form", () => {
    expect(minorToInput(15050, "EGP")).toBe("150.50");
    expect(minorToInput(5, "EGP")).toBe("0.05");
    expect(minorToInput(1500, "JPY")).toBe("1500");
  });
});

describe("rows and dates", () => {
  it("labels rows like the backend (A..Z, AA..)", () => {
    expect([0, 25, 26, 27, 51, 52].map(rowLabel)).toEqual([
      "A",
      "Z",
      "AA",
      "AB",
      "AZ",
      "BA",
    ]);
  });
  it("datetime-local is the viewer's local time", () => {
    const iso = "2027-01-16T18:00:00.000Z";
    expect(localInputToIso(isoToLocalInput(iso))).toBe(iso);
    expect(localInputToIso("")).toBeNull();
  });
});

describe("validation mirrors the backend schema", () => {
  it("a valid form has no errors", () => {
    expect(hasErrors(validateEventForm(valid()))).toBe(false);
  });
  it("on-sale must be before the start", () => {
    const r = validateEventForm({ ...valid(), onSaleAt: inDays(11) });
    expect(r.errors.onSaleAt).toMatch(/before the event starts/);
  });
  it("at most 5,000 seats in total", () => {
    const r = validateEventForm({
      ...valid(),
      sections: [
        { name: "A", rows: "100", seatsPerRow: "40", price: "1" },
        { name: "B", rows: "10", seatsPerRow: "101", price: "1" },
      ],
    });
    expect(r.formError).toBe("An event can have at most 5,000 seats.");
  });
  it("rows 1-100, seats per row 1-200, a price, unique names", () => {
    const r = validateEventForm({
      ...valid(),
      sections: [
        { name: "VIP", rows: "0", seatsPerRow: "201", price: "x" },
        { name: "VIP", rows: "1", seatsPerRow: "1", price: "1" },
      ],
    });
    expect(r.sectionErrors[0]).toMatchObject({
      rows: "1 to 100.",
      seatsPerRow: "1 to 200.",
    });
    expect(r.sectionErrors[0].price).toMatch(/Enter a price/);
    expect(r.sectionErrors[1].name).toBe("Section names must be different.");
  });
  it("a 3-letter currency code", () => {
    expect(
      validateEventForm({ ...valid(), currency: "EG" }).errors.currency,
    ).toBeTruthy();
  });
  it("edit mode does not check sections (they are read-only)", () => {
    expect(
      hasErrors(
        validateEventForm({ ...valid(), sections: [] }, { mode: "edit" }),
      ),
    ).toBe(false);
  });
});

describe("request bodies", () => {
  it("POST body: camelCase, ISO dates, priceMinor integers", () => {
    const v = valid();
    expect(toCreateBody(v)).toEqual({
      name: "Jazz Night",
      description: "",
      venueName: "Cairo Opera House",
      currency: "EGP",
      startsAt: localInputToIso(v.startsAt),
      onSaleAt: localInputToIso(v.onSaleAt),
      sections: [{ name: "VIP", rows: 10, seatsPerRow: 20, priceMinor: 50000 }],
    });
  });
  it("PATCH body: only the fields that changed, never seats or currency", () => {
    const before = valid();
    expect(toPatchBody(before, { ...before })).toEqual({});
    expect(
      toPatchBody(before, {
        ...before,
        name: " New name ",
        currency: "USD",
        sections: [emptySection()],
      }),
    ).toEqual({
      name: "New name",
    });
  });
  it("loads a /mine/:id event into the form", () => {
    const form = eventToForm({
      name: "X",
      description: null,
      venue_name: "V",
      currency: "EGP",
      starts_at: "2027-01-16T18:00:00.000Z",
      on_sale_at: "2027-01-01T08:00:00.000Z",
      sections: [
        {
          name: "VIP",
          rows: 10,
          seats_per_row: 20,
          price_minor: 50000,
          seat_count: 200,
        },
      ],
    });
    expect(form.sections).toEqual([
      { name: "VIP", rows: "10", seatsPerRow: "20", price: "500.00" },
    ]);
    expect(form.description).toBe("");
  });
});
