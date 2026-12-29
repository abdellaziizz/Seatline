//BETTER TO SEPERATE THE QUERIES in seperated functions and then use them in the transactions

import { getPool, withTransaction } from "../config/db.js";

const countEvents = async () => {
  // Same WHERE as findEvents, otherwise total/totalPages are wrong.
  // COUNT(*) is bigint -> pg returns it as a string, so convert it here.
  const result = await getPool().query(
    "SELECT COUNT(*) AS count FROM events WHERE status = 'published'",
  );
  return Number(result.rows[0].count);
};
// Lowest seat price of an event ("From EGP 150.00"). Prices never change after
// creation, so this is safe to cache. Seat COUNTS are never added here:
// seat state is never cached (decision 19).
const PRICE_FROM = `(SELECT MIN(s.price_minor) FROM event_seats s
                    WHERE s.event_id = e.id) AS price_from_minor`;

const findEvents = async (limit, offset) => {
  const result = await getPool().query(
    `SELECT e.*, ${PRICE_FROM}
FROM events e
WHERE e.status = 'published'
ORDER BY e.starts_at ASC, e.id ASC
LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return result.rows;
};
// PUBLIC lookup (GET /events/:id and the seat map): only PUBLISHED events.
// Drafts and cancelled events -> undefined -> 404, so an organiser's
// unpublished event is never visible (or cached) for everyone.
const findEventsById = async (id) => {
  const result = await getPool().query(
    `SELECT e.*, ${PRICE_FROM}
FROM events e
WHERE e.id = $1
  AND e.status = 'published'`,
    [id],
  );
  return result.rows[0];
};
// WHITELIST: request field (camelCase) -> DB column.
// Only these columns can ever be updated, and the column names come from
// this object, never from the request body, so no SQL injection via keys.
const UPDATABLE_COLUMNS = {
  name: "name",
  description: "description",
  venueName: "venue_name",
  startsAt: "starts_at",
  onSaleAt: "on_sale_at",
  status: "status",
};

const updateEvent = async (eventId, organiserId, fields) => {
  const setParts = [];
  const values = [];
  for (const [key, column] of Object.entries(UPDATABLE_COLUMNS)) {
    if (fields[key] !== undefined) {
      values.push(fields[key]);
      setParts.push(`${column} = $${values.length}`);
    }
  }
  if (setParts.length === 0) return undefined;

  values.push(eventId, organiserId);
  // updated_at is set by the events_set_updated_at trigger.
  // organiser_id in the WHERE = ownership check (not owner -> 0 rows -> 404).
  const result = await getPool().query(
    `UPDATE events
SET ${setParts.join(", ")}
WHERE id = $${values.length - 1}
  AND organiser_id = $${values.length}
RETURNING *`,
    values,
  );
  return result.rows[0];
};

const deleteEvent = async (eventId, organiserId) => {
  const result = await getPool().query(
    `DELETE FROM events
WHERE id = $1
  AND organiser_id = $2
RETURNING id`,
    [eventId, organiserId],
  );
  return result.rows[0];
};

// 0 -> "A", 25 -> "Z", 26 -> "AA", 27 -> "AB" ... (event_seats.row is text)
const rowLabel = (index) => {
  let label = "";
  let n = index;
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
};

const createEvent = async ({
  organiserId,
  name,
  description,
  venueName,
  currency,
  startsAt,
  onSaleAt,
  sections,
}) => {
  // Event + all its seats in ONE transaction: either both exist or neither.
  return withTransaction(async (client) => {
    //1.creating the event
    const eventResult = await client.query(
      `INSERT INTO events
   (organiser_id, name, description, venue_name, currency, starts_at, on_sale_at)
   VALUES ($1, $2, $3, $4, $5, $6, $7)
   RETURNING *`,
      [organiserId, name, description, venueName, currency, startsAt, onSaleAt],
    );
    const event = eventResult.rows[0];

    //2.generating the seats from the layout sent by the organiser
    // seat_id is NOT NULL with no default -> we number seats 1..N per event.
    const seats = [];
    let seatId = 1;
    for (const section of sections) {
      for (let r = 0; r < section.rows; r++) {
        for (let number = 1; number <= section.seatsPerRow; number++) {
          seats.push({
            seatId: seatId++,
            section: section.name,
            row: rowLabel(r),
            number,
            priceMinor: section.priceMinor,
          });
        }
      }
    }

    //3.Bulk insert seats using UNNEST (one query instead of N inserts)
    await client.query(
      `INSERT INTO event_seats
       (event_id, seat_id, section, row, number, price_minor)
       SELECT $1, s.seat_id, s.section, s.row, s.number, s.price_minor
       FROM UNNEST(
         $2::integer[],
         $3::text[],
         $4::text[],
         $5::integer[],
         $6::integer[]
       ) AS s(seat_id, section, row, number, price_minor)`,
      [
        event.id,
        seats.map((s) => s.seatId),
        seats.map((s) => s.section),
        seats.map((s) => s.row),
        seats.map((s) => s.number),
        seats.map((s) => s.priceMinor),
      ],
    );
    return { ...event, seatCount: seats.length };
  });
};
// ---------- organiser views (GET /events/mine, /events/mine/:id) ----------
// Every status (draft, published, cancelled), only the organiser's own events.
// Live seat counts come from event_seats_effective (lazy expiry applied, so an
// expired hold already counts as available) and revenue from PAID orders.
// Never cached: these numbers change with every hold.
const MY_EVENT_SELECT = `
  SELECT e.*,
         seats.total     AS seats_total,
         seats.sold      AS seats_sold,
         seats.held      AS seats_held,
         seats.available AS seats_available,
         seats.price_from_minor,
         paid.orders     AS paid_orders,
         paid.revenue    AS revenue_minor
  FROM events e
  CROSS JOIN LATERAL (
    SELECT COUNT(*)::int                                      AS total,
           COUNT(*) FILTER (WHERE v.status = 'sold')::int      AS sold,
           COUNT(*) FILTER (WHERE v.status = 'held')::int      AS held,
           COUNT(*) FILTER (WHERE v.status = 'available')::int AS available,
           MIN(v.price_minor)                                  AS price_from_minor
    FROM event_seats_effective v
    WHERE v.event_id = e.id
  ) seats
  CROSS JOIN LATERAL (
    SELECT COUNT(*)::int                     AS orders,
           COALESCE(SUM(o.total_minor), 0)  AS revenue
    FROM orders o
    WHERE o.event_id = e.id AND o.status = 'paid'
  ) paid`;

// SUM() is bigint -> pg returns a string. Revenue in minor units stays far
// below 2^53, so a JS number is exact.
const withNumericRevenue = (row) =>
  row && { ...row, revenue_minor: Number(row.revenue_minor) };

const countEventsByOrganiser = async (organiserId) => {
  const result = await getPool().query(
    "SELECT COUNT(*)::int AS n FROM events WHERE organiser_id = $1",
    [organiserId],
  );
  return result.rows[0].n;
};

const findEventsByOrganiser = async (organiserId, limit, offset) => {
  const result = await getPool().query(
    `${MY_EVENT_SELECT}
     WHERE e.organiser_id = $1
     ORDER BY e.created_at DESC, e.id DESC
     LIMIT $2 OFFSET $3`,
    [organiserId, limit, offset],
  );
  return result.rows.map(withNumericRevenue);
};

// Not found OR not the owner -> undefined (the controller answers 404).
const findEventByOrganiser = async (eventId, organiserId) => {
  const result = await getPool().query(
    `${MY_EVENT_SELECT}
     WHERE e.id = $1 AND e.organiser_id = $2`,
    [eventId, organiserId],
  );
  return withNumericRevenue(result.rows[0]);
};

// Sections are not stored as rows: createEvent expands them into seats. Rebuild
// them from the seats, in creation order (lowest seat_id first). Rows are
// labelled A, B, ... and numbered 1..seatsPerRow, so COUNT(DISTINCT row) and
// MAX(number) give back the layout that was sent.
const findSectionsOfEvent = async (eventId) => {
  const result = await getPool().query(
    `SELECT section                AS name,
            COUNT(DISTINCT row)::int AS rows,
            MAX(number)            AS seats_per_row,
            MIN(price_minor)       AS price_minor,
            COUNT(*)::int          AS seat_count
     FROM event_seats
     WHERE event_id = $1
     GROUP BY section
     ORDER BY MIN(seat_id)`,
    [eventId],
  );
  return result.rows;
};

// Hold queries moved to repositories/holdRepository.js
export {
  countEventsByOrganiser,
  findEventsByOrganiser,
  findEventByOrganiser,
  findSectionsOfEvent,
  countEvents,
  findEvents,
  findEventsById,
  updateEvent,
  deleteEvent,
  createEvent,
};
