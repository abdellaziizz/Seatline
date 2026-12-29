// Common starting point for checkout/webhook/sweeper tests:
// organiser + published event with `seatCount` seats + a customer (and token)
// who holds `seatIds` through the REAL POST /holds endpoint.
import api from "./api.js";
import createTestEvent from "./createTestEvent.js";
import createTestSeats from "./createTestSeats.js";
import createTestUser from "./createTestUser.js";
import createTestToken from "./createTestToken.js";

export const createCustomer = async (pool) => {
  const id = await createTestUser(pool);
  return { id, token: createTestToken({ id }) };
};

export const holdSeatsViaApi = async (token, eventId, seatIds) => {
  const res = await api()
    .post(`/api/events/${eventId}/holds`)
    .set("Authorization", `Bearer ${token}`)
    .send({ seatIds });
  if (res.status !== 201) {
    throw new Error(`hold failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data.holdId;
};

export const checkoutViaApi = (
  token,
  { holdId, key, paymentMethod = "fake_ok" },
) =>
  api()
    .post("/api/orders")
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key)
    .send({ holdId, paymentMethod });

export const createScenario = async (
  pool,
  { seatCount = 10, seatIds = [1, 2, 3] } = {},
) => {
  const organiserId = await createTestUser(pool, { role: "organiser" });
  const eventId = await createTestEvent(pool, { organiserId });
  await createTestSeats(pool, eventId, seatCount);
  const customer = await createCustomer(pool);
  const holdId = await holdSeatsViaApi(customer.token, eventId, seatIds);
  return { eventId, customer, holdId, seatIds };
};

// Move a hold (and its seats) into the past: "the window is over".
export const expireHold = async (pool, holdId) => {
  await pool.query(
    `UPDATE holds SET expires_at = now() - interval '1 minute' WHERE id = $1`,
    [holdId],
  );
  await pool.query(
    `UPDATE event_seats SET held_until = now() - interval '1 minute'
     WHERE hold_id = $1`,
    [holdId],
  );
};
