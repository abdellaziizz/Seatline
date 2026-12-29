// The browser's copy of a hold, in sessionStorage. There is NO endpoint to
// read a hold, so a refresh of /checkout/:holdId depends on this copy.
//
// One record per hold, saved the moment the hold is created:
//   { holdId, eventId, seatIds, expiresAt, idempotencyKey,
//     event: { id, name, venue_name, starts_at, currency },
//     seats: [{ seat_id, section, row, number, price_minor }],
//     paymentMethod, sentAt, orderId }
//
// idempotencyKey is created ONCE per hold, before anything is sent, so a
// double click, a retry or a refresh all reuse the same key.
const HOLD_PREFIX = "seatline-hold:";
const SELECTION_PREFIX = "seatline-selection:";
// Copies older than this are thrown away (a hold lasts minutes, a payment
// window ten; this only stops sessionStorage from growing).
const STALE_AFTER_MS = 60 * 60 * 1000;

const read = (key) => {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or disabled: the flow still works until a refresh
  }
};
const remove = (key) => {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
};
const keys = () => {
  try {
    return Object.keys(sessionStorage);
  } catch {
    return [];
  }
};

const newKey = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

// --- holds -----------------------------------------------------------------
export const saveHold = (hold, { event, seats }) => {
  const record = {
    holdId: hold.holdId,
    eventId: hold.eventId,
    seatIds: hold.seatIds,
    expiresAt: hold.expiresAt,
    idempotencyKey: newKey(),
    event,
    seats,
    paymentMethod: null,
    sentAt: null,
    orderId: null,
    savedAt: Date.now(),
  };
  write(HOLD_PREFIX + hold.holdId, record);
  return record;
};

export const getHold = (holdId) => read(HOLD_PREFIX + holdId);

export const updateHold = (holdId, patch) => {
  const current = getHold(holdId);
  if (!current) return null;
  const next = { ...current, ...patch };
  write(HOLD_PREFIX + holdId, next);
  return next;
};

// The key for this hold. Never changes once saved.
export const idempotencyKeyFor = (holdId) => {
  const current = getHold(holdId);
  if (!current) return null;
  if (current.idempotencyKey) return current.idempotencyKey;
  return updateHold(holdId, { idempotencyKey: newKey() }).idempotencyKey;
};

export const removeHold = (holdId) => remove(HOLD_PREFIX + holdId);

export const allHolds = () =>
  keys()
    .filter((key) => key.startsWith(HOLD_PREFIX))
    .map((key) => read(key))
    .filter(Boolean);

// Holds of mine that still reserve seats: not expired, or already sent to
// payment (the server extends the hold then).
export const activeHoldsFor = (eventId, now = Date.now()) =>
  allHolds().filter(
    (hold) =>
      hold.eventId === eventId &&
      (hold.sentAt || new Date(hold.expiresAt).getTime() > now),
  );

export const purgeStaleHolds = (now = Date.now()) => {
  for (const hold of allHolds()) {
    if (now - (hold.savedAt ?? 0) > STALE_AFTER_MS) removeHold(hold.holdId);
  }
};

export const clearAllHolds = () => {
  for (const key of keys()) {
    if (key.startsWith(HOLD_PREFIX) || key.startsWith(SELECTION_PREFIX))
      remove(key);
  }
};

// --- selection kept across "sign in first" -----------------------------------
export const saveSelection = (eventId, seatIds) =>
  seatIds.length
    ? write(SELECTION_PREFIX + eventId, seatIds)
    : remove(SELECTION_PREFIX + eventId);

export const loadSelection = (eventId) => {
  const value = read(SELECTION_PREFIX + eventId);
  return Array.isArray(value) ? value.filter((id) => Number.isInteger(id)) : [];
};
