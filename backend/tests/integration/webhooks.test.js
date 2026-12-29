// POST /api/webhooks/fakepay: signature, idempotency, state machine, late events.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import fakeProvider from "../../src/service/fakeProvider.js";
import {
  createScenario,
  createCustomer,
  holdSeatsViaApi,
  checkoutViaApi,
  expireHold,
} from "../helpers/scenario.js";
import {
  payViaWebhook,
  sendWebhook,
  getProviderPaymentId,
} from "../helpers/webhooks.js";
import api from "../helpers/api.js";

let testDatabase;
let pool;
let scenario;
let orderId;

const one = async (sql, params = []) => (await pool.query(sql, params)).rows[0];
const count = async (sql, params = []) =>
  (await pool.query(sql, params)).rows[0].n;

const orderRow = () => one(`SELECT * FROM orders WHERE id = $1`, [orderId]);
const paymentRow = () =>
  one(`SELECT * FROM payments WHERE order_id = $1`, [orderId]);
const ticketCount = () =>
  count(`SELECT COUNT(*)::int AS n FROM tickets WHERE order_id = $1`, [
    orderId,
  ]);
const eventRows = () => count(`SELECT COUNT(*)::int AS n FROM webhook_events`);

// A correctly built webhook for the current order (not sent yet).
const buildFor = async (outcome, options = {}) =>
  fakeProvider.buildWebhook({
    providerPaymentId: await getProviderPaymentId(pool, orderId),
    orderId,
    outcome,
    ...options,
  });

beforeAll(async () => {
  testDatabase = await startTestDatabase();
  pool = testDatabase.pool;
});
afterAll(async () => {
  await stopTestDatabase(testDatabase);
});
beforeEach(async () => {
  await resetDatabase(pool);
  scenario = await createScenario(pool);
  const res = await checkoutViaApi(scenario.customer.token, {
    holdId: scenario.holdId,
    key: "webhook-test-key-001",
  });
  expect(res.status).toBe(202);
  orderId = res.body.data.order.id;
});

describe("valid webhooks", () => {
  it("payment.succeeded: order paid, tickets issued, event recorded as processed", async () => {
    const { res } = await payViaWebhook(pool, orderId, "succeeded");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: true, orderStatus: "paid" });
    expect((await orderRow()).status).toBe("paid");
    expect((await paymentRow()).status).toBe("succeeded");
    expect(await ticketCount()).toBe(3);
    const event = await one(`SELECT processed_at FROM webhook_events`);
    expect(event.processed_at).not.toBeNull();
  });

  it("payment.failed: order failed, payment failed, seats released", async () => {
    const { res } = await payViaWebhook(pool, orderId, "failed");

    expect(res.status).toBe(200);
    expect((await orderRow()).status).toBe("failed");
    expect((await paymentRow()).status).toBe("failed");
    expect(await ticketCount()).toBe(0);
    const seats = await count(
      `SELECT COUNT(*)::int AS n FROM event_seats
       WHERE event_id = $1 AND status = 'available'`,
      [scenario.eventId],
    );
    expect(seats).toBe(10);
  });
});

describe("idempotency (the provider delivers twice)", () => {
  it("the same event twice: second is a duplicate, nothing changes", async () => {
    const webhook = await buildFor("succeeded");
    const first = await sendWebhook(webhook);
    const second = await sendWebhook(webhook);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    expect(await eventRows()).toBe(1);
    expect(await ticketCount()).toBe(3); // not 6
  });

  it("the same event twice IN PARALLEL: processed exactly once", async () => {
    const webhook = await buildFor("succeeded");
    const results = await Promise.all([
      sendWebhook(webhook),
      sendWebhook(webhook),
    ]);

    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(results.filter((r) => r.body.duplicate)).toHaveLength(1);
    expect(await eventRows()).toBe(1);
    expect(await ticketCount()).toBe(3);
  });

  it("a different event for an order that is already paid: ignored", async () => {
    await payViaWebhook(pool, orderId, "succeeded");
    const { res } = await payViaWebhook(pool, orderId, "failed"); // new event id

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ignored: true, orderStatus: "paid" });
    expect((await orderRow()).status).toBe("paid");
    expect(await ticketCount()).toBe(3);
  });
});

describe("signature", () => {
  it("wrong signature: 401 and nothing recorded", async () => {
    const webhook = await buildFor("succeeded");
    const [t] = webhook.headers["Fakepay-Signature"].split(",");
    webhook.headers["Fakepay-Signature"] = `${t},v1=${"0".repeat(64)}`;
    const res = await sendWebhook(webhook);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("SIGNATURE_INVALID");
    expect(await eventRows()).toBe(0);
    expect((await orderRow()).status).toBe("pending");
  });

  it("body changed after signing: 401 (we verify the raw bytes)", async () => {
    const webhook = await buildFor("failed");
    webhook.rawBody = webhook.rawBody.replace(
      "payment.failed",
      "payment.succeeded",
    );
    const res = await sendWebhook(webhook);

    expect(res.status).toBe(401);
    expect((await orderRow()).status).toBe("pending");
  });

  it("old timestamp (10 minutes): 401, even with a valid signature", async () => {
    const tenMinutesAgo = Math.floor(Date.now() / 1000) - 600;
    const webhook = await buildFor("succeeded", { timestamp: tenMinutesAgo });
    const res = await sendWebhook(webhook);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("SIGNATURE_EXPIRED");
  });

  it("missing or malformed header: 400", async () => {
    const webhook = await buildFor("succeeded");
    const missing = await api()
      .post("/api/webhooks/fakepay")
      .set("Content-Type", "application/json")
      .send(webhook.rawBody);
    const malformed = await api()
      .post("/api/webhooks/fakepay")
      .set({ ...webhook.headers, "Fakepay-Signature": "garbage" })
      .send(webhook.rawBody);

    expect(missing.status).toBe(400);
    expect(malformed.status).toBe(400);
  });
});

describe("unknown or late events", () => {
  it("unknown providerPaymentId: 404 and the event is rolled back (a retry can succeed)", async () => {
    const webhook = fakeProvider.buildWebhook({
      providerPaymentId: "fakepay_does-not-exist",
      orderId,
      outcome: "succeeded",
    });
    const res = await sendWebhook(webhook);

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("PAYMENT_NOT_FOUND");
    expect(await eventRows()).toBe(0);
  });

  it("late success after the seats were taken: order failed (seats_lost), payment refunded, no tickets", async () => {
    // The window passes and another customer holds the same seats.
    await expireHold(pool, scenario.holdId);
    const other = await createCustomer(pool);
    await holdSeatsViaApi(other.token, scenario.eventId, scenario.seatIds);

    const { res } = await payViaWebhook(pool, orderId, "succeeded");

    expect(res.status).toBe(200);
    expect(res.body.orderStatus).toBe("failed");
    const order = await orderRow();
    expect(order.status).toBe("failed");
    expect(order.failure_reason).toBe("seats_lost");
    expect((await paymentRow()).status).toBe("refunded");
    expect(await ticketCount()).toBe(0);
    // the other customer's hold is untouched
    const held = await count(
      `SELECT COUNT(*)::int AS n FROM event_seats
       WHERE event_id = $1 AND status = 'held' AND held_by = $2`,
      [scenario.eventId, other.id],
    );
    expect(held).toBe(3);
  });

  it("late success after the window, seats NOT taken: still counts (decision 16)", async () => {
    await expireHold(pool, scenario.holdId);
    const { res } = await payViaWebhook(pool, orderId, "succeeded");

    expect(res.body.orderStatus).toBe("paid");
    expect(await ticketCount()).toBe(3);
  });
});
