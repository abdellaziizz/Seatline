// Dates are shown in the VIEWER's time zone. Event and ticket pages also
// show the zone name ("EET"), so "8:00 PM" is never ambiguous.
const LOCALE = "en-US";

const dayTime = new Intl.DateTimeFormat(LOCALE, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const dayTimeZone = new Intl.DateTimeFormat(LOCALE, {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
const zoneOnly = new Intl.DateTimeFormat(LOCALE, { timeZoneName: "long" });

const valid = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

// "Sat, Jan 16 · 8:00 PM"
export const formatEventDate = (value) => {
  const date = valid(value);
  if (!date) return "";
  const parts = dayTime.formatToParts(date);
  const pick = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return `${pick("weekday")}, ${pick("month")} ${pick("day")} · ${pick("hour")}:${pick("minute")} ${pick("dayPeriod")}`;
};

// "Sat, Jan 16, 2027, 8:00 PM EET"
export const formatDateTimeZone = (value) => {
  const date = valid(value);
  return date ? dayTimeZone.format(date) : "";
};

// "Eastern European Standard Time" (the viewer's zone, for a hint line)
export const viewerTimeZoneName = (at = new Date()) =>
  zoneOnly.formatToParts(at).find((p) => p.type === "timeZoneName")?.value ??
  Intl.DateTimeFormat().resolvedOptions().timeZone;

export const isFuture = (value, now = Date.now()) => {
  const date = valid(value);
  return Boolean(date) && date.getTime() > now;
};

// 125 -> "02:05"
export const formatClock = (totalSeconds) => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
};

const dateOnly = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const timeZone = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "short",
});

// "Dec 28, 2026"
export const formatDate = (value) => {
  const date = valid(value);
  return date ? dateOnly.format(date) : "";
};

// "Dec 28, 8:31:04 PM GMT+2" (timeline entries)
export const formatTimestamp = (value) => {
  const date = valid(value);
  return date ? timeZone.format(date) : "";
};
