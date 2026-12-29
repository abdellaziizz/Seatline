// Seat-map helpers. A seat's IDENTITY is seat_id; its label is
// section + row + number (row letters repeat in every section).

// Same limit as the backend (holdSchema: 1..10 unique seat ids).
export const MAX_SEATS_PER_HOLD = 10;
// Above this many seats the map shows one section at a time (tabs).
export const SECTION_TABS_THRESHOLD = 1000;

// The API sorts rows as text ("AA" before "B"). Sort by length, then A-Z.
export const compareRows = (a, b) =>
  a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

// "VIP C7"
export const seatShortLabel = (seat) =>
  `${seat.section} ${seat.row}${seat.number}`;

// "VIP, row C, seat 7"
export const seatLongLabel = (seat) =>
  `${seat.section}, row ${seat.row}, seat ${seat.number}`;

// "VIP C7", "VIP C7 and VIP C8", "VIP C7, VIP C8 and Regular A1"
export const joinLabels = (labels) => {
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
};

const rowRange = (rows) =>
  rows.length === 1
    ? `Row ${rows[0]}`
    : `Rows ${rows[0]}–${rows[rows.length - 1]}`;

// seats -> sections in order of their LOWEST seat_id, each with sorted rows
// and seats, price range and live counts.
export const groupSeats = (seats = []) => {
  const bySection = new Map();
  for (const seat of seats) {
    let section = bySection.get(seat.section);
    if (!section) {
      section = {
        name: seat.section,
        minSeatId: seat.seat_id,
        priceMin: seat.price_minor,
        priceMax: seat.price_minor,
        total: 0,
        available: 0,
        rowsMap: new Map(),
      };
      bySection.set(seat.section, section);
    }
    section.minSeatId = Math.min(section.minSeatId, seat.seat_id);
    section.priceMin = Math.min(section.priceMin, seat.price_minor);
    section.priceMax = Math.max(section.priceMax, seat.price_minor);
    section.total += 1;
    if (seat.status === "available") section.available += 1;
    if (!section.rowsMap.has(seat.row)) section.rowsMap.set(seat.row, []);
    section.rowsMap.get(seat.row).push(seat);
  }

  return [...bySection.values()]
    .sort((a, b) => a.minSeatId - b.minSeatId)
    .map(({ rowsMap, ...section }) => {
      const rowNames = [...rowsMap.keys()].sort(compareRows);
      return {
        ...section,
        rowLabel: rowRange(rowNames),
        rows: rowNames.map((name) => ({
          name,
          seats: rowsMap.get(name).sort((a, b) => a.number - b.number),
        })),
      };
    });
};

export const countAvailable = (seats = []) =>
  seats.reduce((n, seat) => n + (seat.status === "available" ? 1 : 0), 0);
