import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import createTestEvent from "../helpers/createTestEvent.js";
import createTestSeats from "../helpers/createTestSeats.js";
import createTestUser from "../helpers/createTestUser.js";
import { after } from "node:test";
import api from "../helpers/api.js";
//Simulating a real hold via POST event/:id/holds and use its id
let testDatabase;
let pool;

let userId;
let eventId;
let seatIds; // array
let NUMBER_OF_SEATS = 10;
let holdId;
beforeAll(async () => {
  testDatabase = await startTestDatabase();
  pool = testDatabase.pool;
});
afterAll(async () => {
  await stopTestDatabase();
});

beforeEach(async () => {
  await resetDatabase(pool);
  userId = await createTestUser(pool, { role: "organiser" });
  eventId = await createTestEvent(pool, { userId });
  seatIds = await createTestSeats(pool, eventId, NUMBER_OF_SEATS);
  const holdRes = await api()
    .post(`/api/events/${eventId}/holds`)
    .set("Authorization", `Bearer${token}`)
    .send({ seatIds })
    .expect(holdRes.status)
    .toBe(201);

  holdId = holdRes.body.hold.id;
});
//simulation the request via supertest . now i can access : posthold.header ,status ,body ....

describe("test creating hold", () => {
  it("happy_path : the user have already valid hold and want to purchase them", async () => {
    const res = await api()
      .post("/api/orders")
      .set("Idempotency-Key", "checkout-test-001")
      .set("Authorization", `Bearer${token}`)
      .send({ holdId, paymentMethod: "fake_ok" });
    expect(res.status).tobe(201);
    expect(res.order.status).toBe("paid");
  });
  it("same key, same body ", async () => {
    const firstResponse = await api()
      .post("/api/orders")
      .set("Idempotency-Key", "checkout-replay-001")
      .send({ holdId, paymentMethod: "fake_ok" });
    const secondResponse = await api()
      .post("/api/orders")
      .set("Idempotency-Key", "checkout-replay-001")
      .send({ holdId, paymentMethod: "fake_ok" });
    expect(firstResponse.status).toBe(201);
    expect(secondResponse.status).toBe(201);
    expect(secondResponse.headers["idempotent-replayed"]).toBe("true");
    expect(secondResponse.body.order.id).toBe(firstResponse.body.order.id);
    //i should check if the db also has one order not two
  });
  it("same key, different body", async () => {
    const firstRes = await api()
      .post("/api/orders")
      .set("Idempotency-Key", "checkout-reuse-001")
      .send({ holdId: holdId + 1, paymentMethod: "fake_ok" });
    const secondRes = await api()
      .post("/api/orders")
      .set("Idempotency-Key", "checkout-reuse-001")
      .send({ holdId: holdId + 1, paymentMethod: "fake_ok" });
    expect(secondRes.status).toBe(422);
  });
  it("missing the idempotency key", async () => {
    const res = (await api().post("/api/orders")).send({
      holdId,
      paymentMethod: "fake_ok",
    });
    expect(res.status).toBe(400);
  });
  it("expired hold", async () => {
    // i should manipulate first the expiration time using query
    const res = await api()
      .post("/api/orders")
      .set("Idempotency-Key", "expired-hold-001")
      .send({
        holdId,
        paymentMethod: "fake_ok",
      });

    expect(res.status).toBe(409);
  });
  it("another user hold ", async () => {
    const res = api()
      .post("/api/orders")
      .set("Authorization", `Bearer ${anotherUserToken}`)
      .set("Idempotency-Key", "foreign-hold-001")
      .send({ holdId, paymentMethod: "fake_ok" });
    expect(res.status).toBe(404);
  });
  it("fake_declined", async () => {
    const response = await api()
      .post("/api/orders")
      .set("Idempotency-Key", "declined-payment-001")
      .send({
        holdId,
        paymentMethod: "fake_declined",
      });
    expect(response.body.order.status).toBe("failed");
  });
  it("parallel request with the same key ", async () => {
    const payload = { holdId, paymentMethod: "fake_ok" };
    const key = "parallel-checkout-001";
    const [res1, res2] = Promise.all([
      api().post("/api/orders").set("Idempotency-Key", key).send(payload),

      api().post("/api/orders").set("Idempotency-Key", key).send(payload),
    ]);
    expect([res1.status, res2.status].sort()).toEqual([200, 201]);

    expect(res1.body.order.id).toBe(res2.body.order.id);
  });
  it("get order", async () => {
    const ownerResponse = await api()
      .get(`/api/orders/${orderId}`)
      .set("Authorization", `Bearer ${token}`);

    expect(ownerResponse.status).toBe(200);
    const anotherUserResponse = await api()
      .get(`/api/orders/${orderId}`)
      .set("Authorization", `Bearer ${anotherUserToken}`);

    expect(anotherUserResponse.status).toBe(404);
  });
});
