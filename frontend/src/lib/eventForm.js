// Create / edit event form: the SAME rules as the backend's eventSchema.js,
// checked in the browser first.
import { minorDigits } from "./money.js";

export const LIMITS = {
  nameMax: 200,
  descriptionMax: 5000,
  venueMax: 200,
  sectionsMin: 1,
  sectionsMax: 20,
  sectionNameMax: 50,
  rowsMax: 100,
  seatsPerRowMax: 200,
  seatsMax: 5000, // MAX_SEATS_PER_EVENT
};

// 0 -> "A", 25 -> "Z", 26 -> "AA" (same as the backend's rowLabel)
export const rowLabel = (index) => {
  let label = "";
  let n = index;
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
};

// --- money: the price is typed in MAJOR units ("150.50"), sent in minor ----
// String arithmetic, so "0.1" never becomes 0.09999.
// A half-typed currency ("EG") must not crash Intl: assume 2 digits then.
const digitsFor = (currency) =>
  /^[A-Z]{3}$/.test(currency ?? "") ? minorDigits(currency) : 2;

export const parsePrice = (text, currency) => {
  const digits = digitsFor(currency);
  const value = String(text ?? "").trim();
  const pattern =
    digits > 0 ? new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`) : /^\d+$/;
  if (!pattern.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const minor =
    Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, "0") || 0);
  return Number.isSafeInteger(minor) ? minor : null;
};

export const minorToInput = (minor, currency) => {
  const digits = digitsFor(currency);
  if (!digits) return String(minor);
  const s = String(minor).padStart(digits + 1, "0");
  return `${s.slice(0, -digits)}.${s.slice(-digits)}`;
};

// --- dates: <input type="datetime-local"> works in the viewer's zone -----
const pad = (n) => String(n).padStart(2, "0");
export const isoToLocalInput = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const localInputToIso = (value) => {
  if (!value) return null;
  const d = new Date(value); // "YYYY-MM-DDTHH:mm" is read as LOCAL time
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

// --- sections ------------------------------------------------------------
const toInt = (value) =>
  /^\d+$/.test(String(value).trim()) ? Number(value) : NaN;

export const emptySection = () => ({
  name: "",
  rows: "10",
  seatsPerRow: "20",
  price: "",
});

export const sectionSeatCount = (section) => {
  const rows = toInt(section.rows);
  const per = toInt(section.seatsPerRow);
  return Number.isInteger(rows) && Number.isInteger(per) ? rows * per : 0;
};

export const totalSeatCount = (sections) =>
  sections.reduce((sum, section) => sum + sectionSeatCount(section), 0);

// values: { name, description, venueName, currency, startsAt, onSaleAt,
//           sections: [{ name, rows, seatsPerRow, price }] }  (strings)
// Returns { errors, sectionErrors: [{field: msg}], formError }
export const validateEventForm = (
  values,
  { mode = "create", now = Date.now() } = {},
) => {
  const errors = {};
  const name = values.name.trim();
  if (!name) errors.name = "Enter the event name.";
  else if (name.length > LIMITS.nameMax)
    errors.name = `Use at most ${LIMITS.nameMax} characters.`;

  if (values.description.trim().length > LIMITS.descriptionMax)
    errors.description = `Use at most ${LIMITS.descriptionMax} characters.`;

  const venue = values.venueName.trim();
  if (!venue) errors.venueName = "Enter the venue.";
  else if (venue.length > LIMITS.venueMax)
    errors.venueName = `Use at most ${LIMITS.venueMax} characters.`;

  if (!/^[A-Z]{3}$/.test(values.currency))
    errors.currency = "Use a 3-letter currency code, like EGP.";

  const startsAt = localInputToIso(values.startsAt);
  const onSaleAt = localInputToIso(values.onSaleAt);
  if (!startsAt) errors.startsAt = "Choose when the event starts.";
  else if (mode === "create" && new Date(startsAt).getTime() <= now)
    errors.startsAt = "The event must start in the future.";
  if (!onSaleAt) errors.onSaleAt = "Choose when tickets go on sale.";
  else if (startsAt && new Date(onSaleAt) >= new Date(startsAt))
    errors.onSaleAt = "Tickets must go on sale before the event starts.";

  const sectionErrors = [];
  let formError = null;
  if (mode === "create") {
    const seen = new Set();
    values.sections.forEach((section, i) => {
      const e = {};
      const sectionName = section.name.trim();
      if (!sectionName) e.name = "Enter a section name.";
      else if (sectionName.length > LIMITS.sectionNameMax)
        e.name = `Use at most ${LIMITS.sectionNameMax} characters.`;
      else if (seen.has(sectionName))
        e.name = "Section names must be different.";
      seen.add(sectionName);
      const rows = toInt(section.rows);
      if (!(rows >= 1 && rows <= LIMITS.rowsMax))
        e.rows = `1 to ${LIMITS.rowsMax}.`;
      const per = toInt(section.seatsPerRow);
      if (!(per >= 1 && per <= LIMITS.seatsPerRowMax))
        e.seatsPerRow = `1 to ${LIMITS.seatsPerRowMax}.`;
      if (parsePrice(section.price, values.currency) === null)
        e.price = errors.currency
          ? "Fix the currency first."
          : `Enter a price, like ${minorToInput(15000, values.currency)}.`;
      sectionErrors[i] = e;
    });
    if (values.sections.length < LIMITS.sectionsMin)
      formError = "Add at least one section.";
    else if (values.sections.length > LIMITS.sectionsMax)
      formError = `At most ${LIMITS.sectionsMax} sections.`;
    else if (totalSeatCount(values.sections) > LIMITS.seatsMax)
      formError = `An event can have at most ${LIMITS.seatsMax.toLocaleString("en-US")} seats.`;
  }
  return { errors, sectionErrors, formError };
};

export const hasErrors = ({ errors, sectionErrors, formError }) =>
  Boolean(formError) ||
  Object.keys(errors).length > 0 ||
  sectionErrors.some((e) => e && Object.keys(e).length > 0);

// POST /api/events body (camelCase)
export const toCreateBody = (values) => ({
  name: values.name.trim(),
  description: values.description.trim(),
  venueName: values.venueName.trim(),
  currency: values.currency,
  startsAt: localInputToIso(values.startsAt),
  onSaleAt: localInputToIso(values.onSaleAt),
  sections: values.sections.map((section) => ({
    name: section.name.trim(),
    rows: Number(section.rows),
    seatsPerRow: Number(section.seatsPerRow),
    priceMinor: parsePrice(section.price, values.currency),
  })),
});

// PATCH body: only what changed. Currency, seats and prices are read-only.
export const toPatchBody = (initial, values) => {
  const patch = {};
  const next = toCreateBody({ ...values, sections: [] });
  const before = toCreateBody({ ...initial, sections: [] });
  for (const key of [
    "name",
    "description",
    "venueName",
    "startsAt",
    "onSaleAt",
  ]) {
    if (next[key] !== before[key]) patch[key] = next[key];
  }
  return patch;
};

// GET /api/events/mine/:id row -> form values
export const eventToForm = (event) => ({
  name: event.name ?? "",
  description: event.description ?? "",
  venueName: event.venue_name ?? "",
  currency: event.currency ?? "EGP",
  startsAt: isoToLocalInput(event.starts_at),
  onSaleAt: isoToLocalInput(event.on_sale_at),
  sections: (event.sections ?? []).map((section) => ({
    name: section.name,
    rows: String(section.rows),
    seatsPerRow: String(section.seats_per_row),
    price: minorToInput(section.price_minor, event.currency ?? "EGP"),
  })),
});
