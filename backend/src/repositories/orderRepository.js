import crypto from "crypto";
import AppError from "../utils/appError.js";
import { requestHash } from "../middlewares/idempotencyKey.js";
const findOrderByKey = async (
  client,
  userId,
  idempotencyKey,
  holdId,
  paymentMethod,
) => {
  const existingOrder = await client.query(
    `SELECT * FROM orders WHERE user_id = $1 AND idempotency_key = $2;`,
    [userId, idempotencyKey],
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
  return { seats, totalMinor };
};
const createOrder = async (
  client,
  userId,
  eventId,
  holdId,
  totalMinor,
  currency,
  idempotencyKey,
  requestedHash,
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
//1.check the idempotency
//2.lock the hold
//3.lock the seats
//4.calculate total and create the order+items
//5.fake payment with two scenarios
export { findOrderByKey, checkHold, retrieveSeats, createOrder };
