// The expiry sweeper: cleanup only (correctness never depends on it).
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import holdSweeper from "../../src/jobs/holdSweeper.js";
import {
  createScenario,
  createCustomer,
  holdSeatsViaApi,
  checkoutViaApi,
  expireHold,
} from "../helpers/scenario.js";
import { payViaWebhook } from "../helpers/webhooks.js";

let testDatabase;
let pool;

const one = async (sql, params = []) => (await pool.query(sql, params)).rows[0];
const holdStatus = async (holdId) =>
  (await one(`SELECT status FROM holds WHERE id = $1`, [holdId])).status;
const availableSeats = async (eventId) =>
  (
    await one(
      `SELECT COUNT(*)::int AS n FROM event_seats
       WHERE event_id = $1 AND status = 'available'`,
      [eventId],
    )
  ).n;

beforeAll(async () => {
  testDatabase = await startTestDatabase();
  pool = testDatabase.pool;
});
afterAll(async () => {
  await stopTestDatabase(testDatabase);
});
beforeEach(async () => {
  await resetDatabase(pool);
});

describe("sweepExpiredHolds", () => {
  it("expires expired holds and frees their seats; active holds are untouched", async () => {
    const { eventId, holdId: expiredHold } = await createScenario(pool, {
      seatIds: [1, 2, 3],
    });
    const other = await createCustomer(pool);
    const activeHold = await holdSeatsViaApi(other.token, eventId, [4, 5]);
    await expireHold(pool, expiredHold);

    const result = await holdSweeper.sweepExpiredHolds();

    expect(result).toEqual({ holds: 1, orders: 0, seats: 3 });
    expect(await holdStatus(expiredHold)).toBe("expired");
    expect(await holdStatus(activeHold)).toBe("active");
    expect(await availableSeats(eventId)).toBe(10 - 2);
  });

  it("nothing expired: returns zeros", async () => {
    await createScenario(pool);
    expect(await holdSweeper.sweepExpiredHolds()).toEqual({
      holds: 0,
      orders: 0,
      seats: 0,
    });
  });

  it("batchSize limits one sweep; the next sweep takes the rest", async () => {
    const { eventId, holdId } = await createScenario(pool, { seatIds: [1] });
    const holds = [holdId];
    for (const seat of [2, 3, 4]) {
      const c = await createCustomer(pool);
      holds.push(await holdSeatsViaApi(c.token, eventId, [seat]));
    }
    for (const id of holds) await expireHold(pool, id);

    expect((await holdSweeper.sweepExpiredHolds(3)).holds).toBe(3);
    expect((await holdSweeper.sweepExpiredHolds(3)).holds).toBe(1);
  });

  it("two sweepers in parallel (SKIP LOCKED): every hold swept exactly once, no deadlock", async () => {
    const { eventId, holdId } = await createScenario(pool, { seatIds: [1] });
    const holds = [holdId];
    for (const seat of [2, 3, 4, 5, 6]) {
      const c = await createCustomer(pool);
      holds.push(await holdSeatsViaApi(c.token, eventId, [seat]));
    }
    for (const id of holds) await expireHold(pool, id);

    const [a, b] = await Promise.all([
      holdSweeper.sweepExpiredHolds(),
      holdSweeper.sweepExpiredHolds(),
    ]);

    expect(a.holds + b.holds).toBe(6);
    expect(a.seats + b.seats).toBe(6);
    for (const id of holds) expect(await holdStatus(id)).toBe("expired");
  });

  it("a pending order whose window passed: order failed (payment_timeout), payment failed", async () => {
    const { customer, holdId } = await createScenario(pool);
    const res = await checkoutViaApi(customer.token, {
      holdId,
      key: "sweeper-pending-001",
    });
    const orderId = res.body.data.order.id;
    await expireHold(pool, holdId);

    const result = await holdSweeper.sweepExpiredHolds();

    expect(result.orders).toBe(1);
    const order = await one(`SELECT * FROM orders WHERE id = $1`, [orderId]);
    expect(order.status).toBe("failed");
    expect(order.failure_reason).toBe("payment_timeout");
    const payment = await one(
      `SELECT status FROM payments WHERE order_id = $1`,
      [orderId],
    );
    expect(payment.status).toBe("failed");
  });

  it("a success webhook AFTER the sweeper failed the order: ignored, and the charge is refunded", async () => {
    const { customer, holdId } = await createScenario(pool);
    const res = await checkoutViaApi(customer.token, {
      holdId,
      key: "sweeper-late-001",
    });
    const orderId = res.body.data.order.id;
    await expireHold(pool, holdId);
    await holdSweeper.sweepExpiredHolds();

    const { res: hook } = await payViaWebhook(pool, orderId, "succeeded");

    expect(hook.status).toBe(200);
    expect(hook.body).toMatchObject({
      ignored: true,
      orderStatus: "failed",
      refunded: true,
    });
    const payment = await one(
      `SELECT status FROM payments WHERE order_id = $1`,
      [orderId],
    );
    expect(payment.status).toBe("refunded");
  });
});
