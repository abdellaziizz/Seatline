// Organiser views: GET /api/events/mine and GET /api/events/mine/:id.
// Own events in EVERY status, live seat counts (lazy expiry applied) and
// revenue from paid orders. Never cached.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import createTestUser from "../helpers/createTestUser.js";
import createTestToken from "../helpers/createTestToken.js";
import {
  createCustomer,
  holdSeatsViaApi,
  checkoutViaApi,
  expireHold,
} from "../helpers/scenario.js";
import { payViaWebhook } from "../helpers/webhooks.js";
import api from "../helpers/api.js";

let testDatabase;
let pool;
let organiserToken;
let otherOrganiserToken;

const asOrganiser = (req, token = organiserToken) =>
  req.set("Authorization", `Bearer ${token}`);

// 2 sections: VIP 2 rows x 3 seats (ids 1-6), Floor 3 rows x 4 seats (7-18)
const SECTIONS = [
  { name: "VIP", rows: 2, seatsPerRow: 3, priceMinor: 150000 },
  { name: "Floor", rows: 3, seatsPerRow: 4, priceMinor: 50000 },
];
const createEvent = async (name, token = organiserToken) => {
  const res = await asOrganiser(api().post("/api/events"), token).send({
    name,
    venueName: "Cairo Arena",
    startsAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
    onSaleAt: new Date(Date.now() - 3600_000).toISOString(),
    sections: SECTIONS,
  });
  expect(res.status).toBe(201);
  return res.body.data.id;
};
const setStatus = async (id, status) => {
  const res = await asOrganiser(api().patch(`/api/events/${id}`)).send({
    status,
  });
  expect(res.status).toBe(200);
};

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
  const otherId = await createTestUser(pool, { role: "organiser" });
  organiserToken = createTestToken({ id: organiserId, role: "organiser" });
  otherOrganiserToken = createTestToken({ id: otherId, role: "organiser" });
});

describe("GET /api/events/mine", () => {
  it("lists own events in every status, newest first; never others' events", async () => {
    const draft = await createEvent("Draft show");
    const published = await createEvent("Published show");
    await setStatus(published, "published");
    const cancelled = await createEvent("Cancelled show");
    await setStatus(cancelled, "cancelled");
    await createEvent("Someone else's show", otherOrganiserToken);

    const res = await asOrganiser(api().get("/api/events/mine"));

    expect(res.status).toBe(200);
    expect(res.headers["x-cache"]).toBeUndefined(); // never cached
    const { events, pagination } = res.body.data;
    expect(events.map((e) => [e.id, e.status])).toEqual([
      [cancelled, "cancelled"],
      [published, "published"],
      [draft, "draft"],
    ]);
    expect(pagination).toMatchObject({ page: 1, total: 3, totalPages: 1 });
    expect(events[2]).toMatchObject({
      seats_total: 18,
      seats_sold: 0,
      seats_held: 0,
      seats_available: 18,
      price_from_minor: 50000,
      paid_orders: 0,
      revenue_minor: 0,
    });
  });

  it("paginates", async () => {
    await createEvent("One");
    await createEvent("Two");
    const res = await asOrganiser(api().get("/api/events/mine?page=2&limit=1"));

    expect(res.body.data.events).toHaveLength(1);
    expect(res.body.data.events[0].name).toBe("One");
    expect(res.body.data.pagination).toMatchObject({
      page: 2,
      totalPages: 2,
      hasPreviousPage: true,
      hasNextPage: false,
    });
  });

  it("customer: 403; no token: 401 (so 'mine' is never treated as an id)", async () => {
    const customer = await createCustomer(pool);

    const asCustomer = await api()
      .get("/api/events/mine")
      .set("Authorization", `Bearer ${customer.token}`);
    const anonymous = await api().get("/api/events/mine");
    const anonymousDetail = await api().get(
      `/api/events/mine/${crypto.randomUUID()}`,
    );

    expect(asCustomer.status).toBe(403);
    expect(anonymous.status).toBe(401);
    expect(anonymousDetail.status).toBe(401);
  });
});

describe("GET /api/events/mine/:id", () => {
  it("returns the sections rebuilt from the seats, in creation order", async () => {
    const id = await createEvent("Sections");
    const res = await asOrganiser(api().get(`/api/events/mine/${id}`));

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("draft");
    expect(res.body.data.sections).toEqual([
      {
        name: "VIP",
        rows: 2,
        seats_per_row: 3,
        price_minor: 150000,
        seat_count: 6,
      },
      {
        name: "Floor",
        rows: 3,
        seats_per_row: 4,
        price_minor: 50000,
        seat_count: 12,
      },
    ]);
  });

  it("live counts: sold, held, an EXPIRED hold counts as available; revenue from paid orders", async () => {
    const id = await createEvent("Counts");
    await setStatus(id, "published");

    // buyer 1 pays for 2 VIP seats
    const buyer = await createCustomer(pool);
    const paidHold = await holdSeatsViaApi(buyer.token, id, [1, 2]);
    const checkout = await checkoutViaApi(buyer.token, {
      holdId: paidHold,
      key: "organiser-counts-01",
    });
    await payViaWebhook(pool, checkout.body.data.order.id, "succeeded");
    // buyer 2 holds 3 Floor seats (active)
    const holder = await createCustomer(pool);
    await holdSeatsViaApi(holder.token, id, [7, 8, 9]);
    // buyer 3's hold on 1 seat has expired (the sweeper has NOT run)
    const late = await createCustomer(pool);
    const expired = await holdSeatsViaApi(late.token, id, [10]);
    await expireHold(pool, expired);

    const res = await asOrganiser(api().get(`/api/events/mine/${id}`));

    expect(res.body.data).toMatchObject({
      seats_total: 18,
      seats_sold: 2,
      seats_held: 3,
      seats_available: 13,
      paid_orders: 1,
      revenue_minor: 300000,
    });
  });

  it("another organiser's event or an unknown id: 404", async () => {
    const theirs = await createEvent("Theirs", otherOrganiserToken);

    const notMine = await asOrganiser(api().get(`/api/events/mine/${theirs}`));
    const unknown = await asOrganiser(
      api().get(`/api/events/mine/${crypto.randomUUID()}`),
    );
    const badId = await asOrganiser(api().get("/api/events/mine/not-a-uuid"));

    expect(notMine.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(badId.status).toBe(400);
  });
});

describe("DELETE /api/events/:id", () => {
  it("an event with orders: 422 BAD_REFERENCE (orders are ON DELETE RESTRICT, pg 23001), and nothing is deleted", async () => {
    const id = await createEvent("Has orders");
    await setStatus(id, "published");
    const buyer = await createCustomer(pool);
    const holdId = await holdSeatsViaApi(buyer.token, id, [1]);
    const checkout = await checkoutViaApi(buyer.token, {
      holdId,
      key: "organiser-delete-01",
    });
    expect(checkout.status).toBe(202);

    const res = await asOrganiser(api().delete(`/api/events/${id}`));

    expect(res.status).toBe(422);
    expect(res.body.code).toBe("BAD_REFERENCE");
    const { rows } = await pool.query(`SELECT 1 FROM events WHERE id = $1`, [
      id,
    ]);
    expect(rows).toHaveLength(1);
  });

  it("an event without orders: 204", async () => {
    const id = await createEvent("No orders");
    const res = await asOrganiser(api().delete(`/api/events/${id}`));
    expect(res.status).toBe(204);
  });
});
