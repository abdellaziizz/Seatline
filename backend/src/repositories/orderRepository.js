const findOrderByKey = async (client, userId, idempotencyKey) => {
  const existingOrder = await client.query(
    `SELECT * FROM orders WHERE user_id = $1 AND idempotency_key = $2;`,
    [userId, idempotencyKey],
  );
  const order = existingOrder.rows[0];

  return order;
};
// Ownership is in the WHERE: another user's order -> undefined -> 404.
// The correlated subqueries attach the items and tickets as JSON arrays.
const findOrderById = async (client, orderId, userId) => {
  const existingOrder = await client.query(
    `SELECT o.*,
       COALESCE((SELECT json_agg(json_build_object(
                   'seat_id', oi.seat_id, 'price_minor', oi.price_minor)
                   ORDER BY oi.seat_id)
                 FROM order_items oi WHERE oi.order_id = o.id), '[]') AS items,
       COALESCE((SELECT json_agg(json_build_object(
                   'id', t.id, 'seat_id', t.seat_id, 'code', t.code)
                   ORDER BY t.seat_id)
                 FROM tickets t WHERE t.order_id = o.id), '[]') AS tickets
     FROM orders o
     WHERE o.id = $1 AND o.user_id = $2;`,
    [orderId, userId],
  );
  const order = existingOrder.rows[0];

  return order;
};
const checkHold = async (client, holdId, userId) => {
  const holds = await client.query(
    `SELECT
    h.id, h.event_id, h.user_id, h.status, h.expires_at, e.currency
FROM holds h
JOIN events e ON e.id = h.event_id
WHERE h.id = $1
  AND h.user_id = $2
  AND h.status = 'active'
  AND h.expires_at > app_now()
FOR UPDATE OF h;`,
    [holdId, userId],
  );
  return holds.rows[0];
};
const retrieveSeats = async (client, holdId) => {
  const seats = await client.query(
    `SELECT seat_id, price_minor
FROM event_seats
WHERE hold_id = $1
  AND status = 'held'
  AND held_until > app_now()
FOR UPDATE;`,
    [holdId],
  );
  const totalMinor = seats.rows.reduce(
    (total, seat) => total + seat.price_minor,
    0,
  );
  return { seats: seats.rows, totalMinor };
};
const createOrder = async (
  client,
  {
    userId,
    eventId,
    holdId,
    totalMinor,
    currency,
    idempotencyKey,
    requestedHash,
  },
) => {
  /* Outcome 1: An order is returned.
   Continue checkout.

Outcome 2: No order is returned.
A concurrent request with the same idempotency key won the race.
*/
  const result = await client.query(
    `INSERT INTO orders (
    user_id, event_id, hold_id, total_minor, currency, idempotency_key, request_hash )
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (user_id, idempotency_key)
DO NOTHING
RETURNING *;`,
    [
      userId,
      eventId,
      holdId,
      totalMinor,
      currency,
      idempotencyKey,
      requestedHash,
    ],
  );
  return result.rows[0];
};
// I used "INSERT ... SELECT" instead of "INSERT ... VALUES" because i want to insert multiple rows at once
// unnest() turns two parallel arrays into rows: ([1,2],[100,200]) -> (1,100),(2,200)
const insertOrderItems = async (client, { orderId, eventId, seats }) => {
  const seatIds = seats.map((seat) => seat.seat_id);
  const prices = seats.map((seat) => seat.price_minor);
  const result = await client.query(
    `INSERT INTO order_items (order_id, event_id, seat_id, price_minor)
     SELECT $1, $2, items.seat_id, items.price_minor
     FROM unnest($3::int[], $4::int[]) AS items(seat_id, price_minor)
     RETURNING seat_id, price_minor;`,
    [orderId, eventId, seatIds, prices],
  );
  return result.rows;
};
const insertPayment = async (
  client,
  { orderId, amountMinor, currency, status, providerRef },
) => {
  const result = await client.query(
    `INSERT INTO payments (order_id, amount_minor, currency, status, provider_payment_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *;`,
    [orderId, amountMinor, currency, status, providerRef],
  );
  return result.rows[0];
};
const markSeatsSold = async (client, holdId) => {
  const result = await client.query(
    `UPDATE event_seats
     SET status = 'sold', hold_id = NULL, held_by = NULL, held_until = NULL,
         version = version + 1
     WHERE hold_id = $1 AND status = 'held'
     RETURNING seat_id;`,
    [holdId],
  );
  return result.rows;
};
const markHoldConverted = async (client, holdId) => {
  const result = await client.query(
    `UPDATE holds SET status = 'converted' WHERE id = $1 RETURNING *`,
    [holdId],
  );
  return result.rows;
};
const markOrderPaid = async (client, orderId) => {
  const result = await client.query(
    `UPDATE orders SET status = 'paid' , paid_at = app_now() WHERE id = $1 RETURNING *`,
    [orderId],
  );
  return result.rows[0];
};
const insertTickets = async (client, { orderId, eventId, userId, seatIds }) => {
  const result = await client.query(
    `INSERT INTO tickets (order_id ,event_id , user_id ,seat_id)
  SELECT $1 ,$2 ,$3 , seat_id FROM unnest($4::int[]) AS items(seat_id) RETURNING *;`,
    [orderId, eventId, userId, seatIds],
  );
  return result.rows;
};
const holdExistsForUser = async (client, holdId, userId) => {
  const result = await client.query(
    `SELECT 1 FROM holds WHERE id = $1 AND user_id = $2;`,
    [holdId, userId],
  );
  return result.rows.length > 0;
};
const markOrderFailed = async (client, orderId, failureReason) => {
  const result = await client.query(
    `UPDATE orders SET status = 'failed', failure_reason = $2 WHERE id = $1 RETURNING *`,
    [orderId, failureReason],
  );
  return result.rows[0];
};
// Payment window: keep the hold AND its seats reserved while we wait for the
// webhook. Both must move together: lazy expiry checks event_seats.held_until.
const extendHold = async (client, holdId, seconds) => {
  const result = await client.query(
    `UPDATE holds
     SET expires_at = app_now() + make_interval(secs => $2)
     WHERE id = $1
     RETURNING expires_at`,
    [holdId, seconds],
  );
  const expiresAt = result.rows[0].expires_at;
  await client.query(
    `UPDATE event_seats SET held_until = $2
     WHERE hold_id = $1 AND status = 'held'`,
    [holdId, expiresAt],
  );
  return expiresAt;
};
// The seats of an order were recorded in order_items at checkout.
const findOrderSeatIds = async (client, orderId) => {
  const result = await client.query(
    `SELECT seat_id FROM order_items WHERE order_id = $1 ORDER BY seat_id`,
    [orderId],
  );
  return result.rows.map((row) => row.seat_id);
};
// Late-webhook safety: which seats does this hold STILL own? (locked)
// No held_until check on purpose (decision 16): if the window passed but nobody
// took the seats yet, the payment still counts.
const lockHeldSeatsOfHold = async (client, holdId) => {
  const result = await client.query(
    `SELECT seat_id FROM event_seats
     WHERE hold_id = $1 AND status = 'held'
     ORDER BY seat_id
     FOR UPDATE`,
    [holdId],
  );
  return result.rows.map((row) => row.seat_id);
};
// Used when an order fails: release the hold even if its time already passed
// (holdRepository.markHoldReleased only releases NON-expired holds).
const releaseHoldOfOrder = async (client, holdId) => {
  await client.query(
    `UPDATE holds SET status = 'released' WHERE id = $1 AND status = 'active'`,
    [holdId],
  );
};
// ---------- read models for the client (GET /orders, GET /orders/:id) ----------
// Explicit column list: idempotency_key, request_hash and user_id never leave
// the database here. Items and tickets carry the seat's section/row/number
// (from event_seats: seat positions never change after creation) and the
// order carries a small event summary, so the UI needs no extra requests.
const ORDER_DETAILS_SELECT = `
  SELECT o.id, o.event_id, o.hold_id, o.status, o.total_minor, o.currency,
         o.failure_reason, o.created_at, o.updated_at, o.paid_at,
         json_build_object('id', e.id, 'name', e.name,
                           'venue_name', e.venue_name,
                           'starts_at', e.starts_at) AS event,
         COALESCE((SELECT json_agg(json_build_object(
                     'seat_id', oi.seat_id, 'price_minor', oi.price_minor,
                     'section', s.section, 'row', s.row, 'number', s.number)
                     ORDER BY oi.seat_id)
                   FROM order_items oi
                   JOIN event_seats s
                     ON s.event_id = oi.event_id AND s.seat_id = oi.seat_id
                   WHERE oi.order_id = o.id), '[]') AS items,
         COALESCE((SELECT json_agg(json_build_object(
                     'id', t.id, 'seat_id', t.seat_id, 'code', t.code,
                     'section', s.section, 'row', s.row, 'number', s.number)
                     ORDER BY t.seat_id)
                   FROM tickets t
                   JOIN event_seats s
                     ON s.event_id = t.event_id AND s.seat_id = t.seat_id
                   WHERE t.order_id = o.id), '[]') AS tickets
  FROM orders o
  JOIN events e ON e.id = o.event_id`;

// Ownership in the WHERE: another user's order -> undefined -> 404.
const findOrderDetails = async (client, orderId, userId) => {
  const result = await client.query(
    `${ORDER_DETAILS_SELECT}
     WHERE o.id = $1 AND o.user_id = $2`,
    [orderId, userId],
  );
  return result.rows[0];
};

// Newest first; id breaks ties so pages never overlap.
// Uses orders_user_id_idx (user_id, created_at DESC).
const findOrdersByUser = async (client, userId, limit, offset) => {
  const result = await client.query(
    `${ORDER_DETAILS_SELECT}
     WHERE o.user_id = $1
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT $2 OFFSET $3`,
    [userId, limit, offset],
  );
  return result.rows;
};

const countOrdersByUser = async (client, userId) => {
  const result = await client.query(
    `SELECT COUNT(*)::int AS n FROM orders WHERE user_id = $1`,
    [userId],
  );
  return result.rows[0].n;
};

export {
  findOrderDetails,
  findOrdersByUser,
  countOrdersByUser,
  lockHeldSeatsOfHold,
  releaseHoldOfOrder,
  extendHold,
  findOrderSeatIds,
  findOrderByKey,
  findOrderById,
  checkHold,
  retrieveSeats,
  createOrder,
  holdExistsForUser,
  insertPayment,
  markSeatsSold,
  markHoldConverted,
  markOrderPaid,
  markOrderFailed,
  insertTickets,
  insertOrderItems,
};
