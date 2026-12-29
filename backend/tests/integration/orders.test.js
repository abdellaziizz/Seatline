// POST /api/orders (idempotent checkout) and GET /api/orders/:id
// Day 8: checkout answers 202 + "pending"; the result arrives by webhook.
// Goes through the REAL HTTP stack (supertest): routes -> middlewares ->
// controller -> service -> repository -> Testcontainers Postgres.
//
// Every test starts from: 1 organiser, 1 event with 10 seats, 2 customers,
// and customer 1 holding seats [1, 2, 3] via the real POST /holds endpoint.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import createTestEvent from "../helpers/createTestEvent.js";
import createTestSeats from "../helpers/createTestSeats.js";
import createTestUser from "../helpers/createTestUser.js";
import createTestToken from "../helpers/createTestToken.js";
import api from "../helpers/api.js";
import { payViaWebhook } from "../helpers/webhooks.js";

const NUMBER_OF_SEATS = 10;
const HELD_SEATS = [1, 2, 3];
const SEAT_PRICE = 10000; // createTestSeats uses 10000 for every seat

let testDatabase;
let pool;
let eventId;
let customerId;
let token; // customer who owns the hold
let otherToken; // another customer
let holdId;

// ---------- helpers: read the DATABASE (source of truth), not only HTTP ----------
const countRows = async (table, whereSql = "TRUE", params = []) => {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS n FROM ${table} WHERE ${whereSql}`,
    params,
  );
  return rows[0].n;
};

const getSeatStatuses = async () => {
  const { rows } = await pool.query(
    `SELECT seat_id, status FROM event_seats
     WHERE event_id = $1 AND seat_id = ANY($2::int[])
     ORDER BY seat_id`,
    [eventId, HELD_SEATS],
  );
  return rows.map((r) => r.status);
};

const getHoldStatus = async () => {
  const { rows } = await pool.query(`SELECT status FROM holds WHERE id = $1`, [
    holdId,
  ]);
  return rows[0].status;
};

// POST /api/orders as `authToken` with the given key and body.
const checkout = (key, body, authToken = token) => {
  const req = api()
    .post("/api/orders")
    .set("Authorization", `Bearer ${authToken}`);
  if (key) req.set("Idempotency-Key", key);
  return req.send(body);
};

// ---------- lifecycle ----------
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
  await createTestSeats(pool, eventId, NUMBER_OF_SEATS);

  customerId = await createTestUser(pool);
  const otherCustomerId = await createTestUser(pool);
  token = createTestToken({ id: customerId });
  otherToken = createTestToken({ id: otherCustomerId });

  // A REAL hold through the API (not inserted by hand).
  const holdRes = await api()
    .post(`/api/events/${eventId}/holds`)
    .set("Authorization", `Bearer ${token}`)
    .send({ seatIds: HELD_SEATS });
  expect(holdRes.status).toBe(201);
  holdId = holdRes.body.data.holdId;
});

// ---------- tests ----------
describe("POST /api/orders", () => {
  it("happy path: 202 pending, then the success webhook pays, issues tickets, sells seats", async () => {
    const res = await checkout("checkout-happy-001", {
      holdId,
      paymentMethod: "fake_ok",
    });

    expect(res.status).toBe(202);
    expect(res.headers["idempotent-replayed"]).toBeUndefined();
    const pending = res.body.data.order;
    expect(pending.status).toBe("pending");
    expect(pending.total_minor).toBe(SEAT_PRICE * HELD_SEATS.length);
    expect(pending.request_hash).toBeUndefined(); // internal, never sent
    expect(pending.providerPaymentId).toBeUndefined(); // internal too
    // waiting for the provider: no tickets yet, seats still held, payment pending
    expect(await countRows("tickets")).toBe(0);
    expect(await getSeatStatuses()).toEqual(["held", "held", "held"]);
    expect(
      await countRows("payments", "order_id = $1 AND status = 'pending'", [
        pending.id,
      ]),
    ).toBe(1);

    const { res: hook } = await payViaWebhook(pool, pending.id, "succeeded");
    expect(hook.status).toBe(200);
    expect(hook.body.orderStatus).toBe("paid");

    const { rows } = await pool.query(`SELECT * FROM orders WHERE id = $1`, [
      pending.id,
    ]);
    const order = rows[0];
    expect(order.status).toBe("paid");
    expect(order.paid_at).not.toBeNull();

    // database
    expect(await countRows("tickets", "order_id = $1", [order.id])).toBe(
      HELD_SEATS.length,
    );
    expect(await countRows("order_items", "order_id = $1", [order.id])).toBe(
      HELD_SEATS.length,
    );
    expect(
      await countRows("payments", "order_id = $1 AND status = 'succeeded'", [
        order.id,
      ]),
    ).toBe(1);
    expect(await getSeatStatuses()).toEqual(["sold", "sold", "sold"]);
    expect(await getHoldStatus()).toBe("converted");
  });

  it("same key + same body: replays the same order (200 + header), one row in DB", async () => {
    const body = { holdId, paymentMethod: "fake_ok" };
    const first = await checkout("checkout-replay-001", body);
    const second = await checkout("checkout-replay-001", body);

    expect(first.status).toBe(202);
    expect(second.status).toBe(200);
    expect(second.headers["idempotent-replayed"]).toBe("true");
    expect(second.body.data.order.id).toBe(first.body.data.order.id);

    expect(await countRows("orders")).toBe(1);
    expect(await countRows("payments")).toBe(1); // no second payment intent
  });

  it("same key + different body: 422", async () => {
    const first = await checkout("checkout-reuse-001", {
      holdId,
      paymentMethod: "fake_ok",
    });
    const second = await checkout("checkout-reuse-001", {
      holdId,
      paymentMethod: "fake_declined", // different body, same key
    });

    expect(first.status).toBe(202);
    expect(second.status).toBe(422);
    expect(second.body.code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(await countRows("orders")).toBe(1);
  });

  it("missing Idempotency-Key header: 400 and nothing stored", async () => {
    const res = await checkout(null, { holdId, paymentMethod: "fake_ok" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("IDEMPOTENCY_KEY_MISSING");
    expect(await countRows("orders")).toBe(0);
    expect(await getHoldStatus()).toBe("active");
  });

  it("expired hold: 409 and no order", async () => {
    // Move the hold into the past (both places the code checks).
    await pool.query(
      `UPDATE holds SET expires_at = now() - interval '1 minute' WHERE id = $1`,
      [holdId],
    );
    await pool.query(
      `UPDATE event_seats SET held_until = now() - interval '1 minute' WHERE hold_id = $1`,
      [holdId],
    );

    const res = await checkout("checkout-expired-001", {
      holdId,
      paymentMethod: "fake_ok",
    });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("HOLD_NOT_VALID");
    expect(await countRows("orders")).toBe(0);
    expect(await countRows("tickets")).toBe(0);
  });

  it("another user's hold: 404 (don't reveal it exists), hold untouched", async () => {
    const res = await checkout(
      "checkout-foreign-001",
      { holdId, paymentMethod: "fake_ok" },
      otherToken,
    );

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("HOLD_NOT_FOUND");
    expect(await countRows("orders")).toBe(0);
    expect(await getHoldStatus()).toBe("active");
    expect(await getSeatStatuses()).toEqual(["held", "held", "held"]);
  });

  it("declined payment: the failure webhook fails the order, releases hold and seats", async () => {
    const res = await checkout("checkout-declined-001", {
      holdId,
      paymentMethod: "fake_declined",
    });
    expect(res.status).toBe(202);
    expect(res.body.data.order.status).toBe("pending");

    const { res: hook } = await payViaWebhook(
      pool,
      res.body.data.order.id,
      "failed",
    );
    expect(hook.status).toBe(200);
    expect(hook.body.orderStatus).toBe("failed");

    const { rows } = await pool.query(`SELECT * FROM orders WHERE id = $1`, [
      res.body.data.order.id,
    ]);
    const order = rows[0];
    expect(order.status).toBe("failed");
    expect(order.paid_at).toBeNull();
    expect(order.failure_reason).toBe("payment_declined");

    expect(await countRows("tickets")).toBe(0);
    expect(
      await countRows("payments", "order_id = $1 AND status = 'failed'", [
        order.id,
      ]),
    ).toBe(1);
    expect(await getHoldStatus()).toBe("released");
    expect(await getSeatStatuses()).toEqual([
      "available",
      "available",
      "available",
    ]);

    // The key is used up: retrying with the SAME key replays the failure.
    const retry = await checkout("checkout-declined-001", {
      holdId,
      paymentMethod: "fake_declined",
    });
    expect(retry.status).toBe(200);
    expect(retry.body.data.order.id).toBe(order.id);
  });

  it("two parallel requests with the same key: one order, one 202 + one 200", async () => {
    const body = { holdId, paymentMethod: "fake_ok" };
    const [res1, res2] = await Promise.all([
      checkout("checkout-parallel-001", body),
      checkout("checkout-parallel-001", body),
    ]);

    expect([res1.status, res2.status].sort()).toEqual([200, 202]);
    expect(res1.body.data.order.id).toBe(res2.body.data.order.id);

    expect(await countRows("orders")).toBe(1);
    expect(await countRows("payments")).toBe(1); // not 2x
  });

  it("validation: bad holdId or unknown paymentMethod -> 400", async () => {
    const badHold = await checkout("checkout-invalid-001", {
      holdId: "not-a-uuid",
      paymentMethod: "fake_ok",
    });
    const badMethod = await checkout("checkout-invalid-002", {
      holdId,
      paymentMethod: "cash",
    });

    expect(badHold.status).toBe(400);
    expect(badMethod.status).toBe(400);
    expect(await countRows("orders")).toBe(0);
  });
});

describe("GET /api/orders/:id", () => {
  it("owner gets the order with items and tickets; others get 404", async () => {
    const created = await checkout("checkout-get-001", {
      holdId,
      paymentMethod: "fake_ok",
    });
    const orderId = created.body.data.order.id;
    await payViaWebhook(pool, orderId, "succeeded");

    const owner = await api()
      .get(`/api/orders/${orderId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(owner.status).toBe(200);
    expect(owner.body.data.order.id).toBe(orderId);
    expect(owner.body.data.order.items).toHaveLength(HELD_SEATS.length);
    expect(owner.body.data.order.tickets).toHaveLength(HELD_SEATS.length);

    const other = await api()
      .get(`/api/orders/${orderId}`)
      .set("Authorization", `Bearer ${otherToken}`);
    expect(other.status).toBe(404);
    expect(other.body.code).toBe("ORDER_NOT_FOUND");

    const missing = await api()
      .get(`/api/orders/${crypto.randomUUID()}`)
      .set("Authorization", `Bearer ${token}`);
    expect(missing.status).toBe(404);
  });

  it("without a token: 401", async () => {
    const res = await api().get(`/api/orders/${crypto.randomUUID()}`);
    expect(res.status).toBe(401);
  });
});

// ---------- frontend read models (My orders, order page) ----------
const holdMore = async (seatIds, authToken = token) => {
  const res = await api()
    .post(`/api/events/${eventId}/holds`)
    .set("Authorization", `Bearer ${authToken}`)
    .send({ seatIds });
  expect(res.status).toBe(201);
  return res.body.data.holdId;
};
const listOrders = (query = "", authToken = token) =>
  api().get(`/api/orders${query}`).set("Authorization", `Bearer ${authToken}`);

describe("GET /api/orders (My orders)", () => {
  it("newest first, with event summary and seat positions; never the key or hash", async () => {
    const first = await checkout("list-first-0001", {
      holdId,
      paymentMethod: "fake_ok",
    });
    await payViaWebhook(pool, first.body.data.order.id, "succeeded");
    const secondHold = await holdMore([4, 5]);
    const second = await checkout("list-second-001", {
      holdId: secondHold,
      paymentMethod: "fake_declined",
    });

    const res = await listOrders();

    expect(res.status).toBe(200);
    const { orders, pagination } = res.body.data;
    expect(orders.map((o) => o.id)).toEqual([
      second.body.data.order.id,
      first.body.data.order.id,
    ]);
    expect(pagination).toEqual({
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });

    const paid = orders[1];
    expect(paid.status).toBe("paid");
    expect(paid.paid_at).toEqual(expect.any(String));
    expect(paid.event).toMatchObject({
      id: eventId,
      name: "Test Event",
      venue_name: "Test Venue",
    });
    expect(paid.event.starts_at).toEqual(expect.any(String));
    // createTestSeats: section "A", row "A", number = seat id
    expect(paid.items).toEqual(
      HELD_SEATS.map((id) => ({
        seat_id: id,
        price_minor: SEAT_PRICE,
        section: "A",
        row: "A",
        number: id,
      })),
    );
    expect(paid.tickets).toHaveLength(HELD_SEATS.length);
    expect(paid.tickets[0]).toMatchObject({
      seat_id: 1,
      section: "A",
      row: "A",
      number: 1,
    });
    expect(paid.tickets[0].code).toEqual(expect.any(String));

    for (const order of orders) {
      expect(order.idempotency_key).toBeUndefined();
      expect(order.request_hash).toBeUndefined();
      expect(order.user_id).toBeUndefined();
    }
  });

  it("paginates (limit=1) and only shows the caller's own orders", async () => {
    await checkout("page-first-0001", { holdId, paymentMethod: "fake_ok" });
    const secondHold = await holdMore([4]);
    await checkout("page-second-001", {
      holdId: secondHold,
      paymentMethod: "fake_ok",
    });

    const page2 = await listOrders("?page=2&limit=1");
    expect(page2.body.data.orders).toHaveLength(1);
    expect(page2.body.data.pagination).toMatchObject({
      page: 2,
      limit: 1,
      total: 2,
      totalPages: 2,
      hasNextPage: false,
      hasPreviousPage: true,
    });

    const other = await listOrders("", otherToken);
    expect(other.status).toBe(200);
    expect(other.body.data.orders).toEqual([]);
    expect(other.body.data.pagination.total).toBe(0);
  });

  it("bad pagination: 400; no token: 401", async () => {
    expect((await listOrders("?limit=500")).status).toBe(400);
    expect((await api().get("/api/orders")).status).toBe(401);
  });
});

describe("GET /api/orders/:id (order page shape)", () => {
  it("has the event summary and seat positions, and never the key", async () => {
    const created = await checkout("detail-shape-001", {
      holdId,
      paymentMethod: "fake_ok",
    });
    // the 202 response does not leak the key either
    expect(created.body.data.order.idempotency_key).toBeUndefined();

    const res = await api()
      .get(`/api/orders/${created.body.data.order.id}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    const { order } = res.body.data;
    expect(order.status).toBe("pending");
    expect(order.event.id).toBe(eventId);
    expect(order.items[0]).toMatchObject({ section: "A", row: "A", number: 1 });
    expect(order.tickets).toEqual([]);
    expect(order.idempotency_key).toBeUndefined();
    expect(order.request_hash).toBeUndefined();
  });
});
