// The LAST line of defence against overselling: UNIQUE(event_id, seat_id) on
// tickets. Even if every application check had a bug, the database refuses a
// second ticket for the same seat. These tests FAIL if the constraint is
// removed from the migration (try it: comment out tickets_event_seat_key).
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import createTestUser from "../helpers/createTestUser.js";
import createTestEvent from "../helpers/createTestEvent.js";
import createTestSeats from "../helpers/createTestSeats.js";

let testDatabase;
let pool;
let eventId;
let buyerA;
let buyerB;

// An order row straight in SQL (bypassing all app logic on purpose).
const insertOrder = async (userId, key) => {
  const { rows } = await pool.query(
    `INSERT INTO orders (user_id, event_id, total_minor, currency,
                         idempotency_key, request_hash)
     VALUES ($1, $2, 10000, 'EGP', $3, 'test-hash')
     RETURNING id`,
    [userId, eventId, key],
  );
  return rows[0].id;
};
const insertTicket = (client, orderId, userId, seatId) =>
  client.query(
    `INSERT INTO tickets (order_id, user_id, event_id, seat_id)
     VALUES ($1, $2, $3, $4)`,
    [orderId, userId, eventId, seatId],
  );

beforeAll(async () => {
  testDatabase = await startTestDatabase();
  pool = testDatabase.pool;
});
afterAll(async () => {
  await stopTestDatabase(testDatabase);
});
beforeEach(async () => {
  await resetDatabase(pool);
  const organiserId = await createTestUser(pool, { role: "organiser" });
  eventId = await createTestEvent(pool, { organiserId });
  await createTestSeats(pool, eventId, 3);
  buyerA = await createTestUser(pool);
  buyerB = await createTestUser(pool);
});

describe("tickets_event_seat_key (UNIQUE(event_id, seat_id))", () => {
  it("a second ticket for the same seat is rejected (23505), even from another order", async () => {
    const orderA = await insertOrder(buyerA, "constraint-order-a");
    const orderB = await insertOrder(buyerB, "constraint-order-b");
    await insertTicket(pool, orderA, buyerA, 1);

    const err = await insertTicket(pool, orderB, buyerB, 1).catch((e) => e);

    expect(err.code).toBe("23505");
    expect(err.constraint).toBe("tickets_event_seat_key");
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS n FROM tickets WHERE event_id = $1 AND seat_id = 1`,
      [eventId],
    );
    expect(rows[0].n).toBe(1);
  });

  it("two parallel transactions racing for the same seat: exactly one wins", async () => {
    const orderA = await insertOrder(buyerA, "constraint-race-a");
    const orderB = await insertOrder(buyerB, "constraint-race-b");

    const attempt = async (orderId, userId) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await insertTicket(client, orderId, userId, 2);
        await client.query("COMMIT");
        return "won";
      } catch (e) {
        await client.query("ROLLBACK");
        return e.code;
      } finally {
        client.release();
      }
    };
    const results = await Promise.all([
      attempt(orderA, buyerA),
      attempt(orderB, buyerB),
    ]);

    expect(results.sort()).toEqual(["23505", "won"]);
  });

  it("DEMO: without the constraint the same seat CAN be sold twice (rolled back)", async () => {
    // This is what the constraint protects us from. Done inside a transaction
    // that is ROLLED BACK, so the constraint is back right after the test.
    const orderA = await insertOrder(buyerA, "constraint-demo-a");
    const orderB = await insertOrder(buyerB, "constraint-demo-b");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `ALTER TABLE tickets DROP CONSTRAINT tickets_event_seat_key`,
      );
      await insertTicket(client, orderA, buyerA, 3);
      await insertTicket(client, orderB, buyerB, 3); // no error now!
      const { rows } = await client.query(
        `SELECT COUNT(*)::int AS n FROM tickets WHERE event_id = $1 AND seat_id = 3`,
        [eventId],
      );
      expect(rows[0].n).toBe(2); // oversold
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
    // and the constraint is still there
    const { rows } = await pool.query(
      `SELECT 1 FROM pg_constraint WHERE conname = 'tickets_event_seat_key'`,
    );
    expect(rows).toHaveLength(1);
  });
});
