// Day 9: Redis cache-aside for events.
// Real Postgres + real Redis (two Testcontainers), real HTTP (supertest).
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import Redis from "ioredis";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import { startTestRedis, stopTestRedis } from "../setup/redis.js";
import { getRedis, setRedis, REDIS_OPTIONS } from "../../src/config/redis.js";
import { getOrLoad, acquireLock, releaseLock } from "../../src/cache/cache.js";
import { eventKey } from "../../src/cache/eventCache.js";
import config from "../../src/config/config.js";
import createTestUser from "../helpers/createTestUser.js";
import createTestEvent from "../helpers/createTestEvent.js";
import createTestSeats from "../helpers/createTestSeats.js";
import createTestToken from "../helpers/createTestToken.js";
import { createCustomer, holdSeatsViaApi } from "../helpers/scenario.js";
import api from "../helpers/api.js";

let testDatabase;
let testRedis;
let pool;
let organiserToken;
let organiserId;
let eventId;

const getEvent = (id = eventId) => api().get(`/api/events/${id}`);
const getList = () => api().get("/api/events?page=1&limit=20");
const patchEvent = (body, id = eventId) =>
  api()
    .patch(`/api/events/${id}`)
    .set("Authorization", `Bearer ${organiserToken}`)
    .send(body);

beforeAll(async () => {
  [testDatabase, testRedis] = await Promise.all([
    startTestDatabase(),
    startTestRedis(),
  ]);
  pool = testDatabase.pool;
});
afterAll(async () => {
  await Promise.all([stopTestDatabase(testDatabase), stopTestRedis(testRedis)]);
});
beforeEach(async () => {
  await resetDatabase(pool);
  await testRedis.client.flushall();
  organiserId = await createTestUser(pool, { role: "organiser" });
  organiserToken = createTestToken({ id: organiserId, role: "organiser" });
  eventId = await createTestEvent(pool, { organiserId });
  await createTestSeats(pool, eventId, 5);
});

describe("cache-aside: event detail", () => {
  it("first GET is a MISS, second is a HIT with the same body", async () => {
    const first = await getEvent();
    const second = await getEvent();

    expect(first.status).toBe(200);
    expect(first.headers["x-cache"]).toBe("MISS");
    expect(second.headers["x-cache"]).toBe("HIT");
    expect(second.body).toEqual(first.body);
  });

  it("the second GET really comes from Redis (a direct SQL change is not seen)", async () => {
    await getEvent(); // fills the cache
    await pool.query(
      `UPDATE events SET name = 'Changed in SQL' WHERE id = $1`,
      [eventId],
    );

    const res = await getEvent();
    expect(res.headers["x-cache"]).toBe("HIT");
    expect(res.body.data.name).toBe("Test Event"); // old, cached
  });

  it("SPEC: an organiser edits the event and the next GET returns the new data", async () => {
    await getEvent(); // cached
    const patch = await patchEvent({ name: "New Name" });
    expect(patch.status).toBe(200);

    const res = await getEvent();
    expect(res.headers["x-cache"]).toBe("MISS"); // key was deleted
    expect(res.body.data.name).toBe("New Name");
  });

  it("delete invalidates: the next GET is 404, not the cached event", async () => {
    await getEvent();
    const del = await api()
      .delete(`/api/events/${eventId}`)
      .set("Authorization", `Bearer ${organiserToken}`);
    expect(del.status).toBe(204);

    expect((await getEvent()).status).toBe(404);
  });

  it("draft events are not public: detail and seat map are 404, nothing cached", async () => {
    const draftId = await createTestEvent(pool, {
      organiserId,
      status: "draft",
    });

    expect((await getEvent(draftId)).status).toBe(404);
    expect((await api().get(`/api/events/${draftId}/seats`)).status).toBe(404);
    expect(await getRedis().exists(eventKey(draftId))).toBe(0);
  });

  it('"not found" is never cached', async () => {
    const missingId = crypto.randomUUID();
    expect((await getEvent(missingId)).status).toBe(404);
    expect(await getRedis().exists(eventKey(missingId))).toBe(0);
  });

  it("TTL has jitter: between base and base + jitter seconds", async () => {
    await getEvent();
    const pttl = await getRedis().pttl(eventKey(eventId));
    const { eventTtlSeconds, jitterSeconds } = config.cache;
    expect(pttl).toBeGreaterThan((eventTtlSeconds - 1) * 1000);
    expect(pttl).toBeLessThanOrEqual((eventTtlSeconds + jitterSeconds) * 1000);
  });
});

describe("cache-aside: event list", () => {
  it("MISS then HIT", async () => {
    expect((await getList()).headers["x-cache"]).toBe("MISS");
    expect((await getList()).headers["x-cache"]).toBe("HIT");
  });

  it("editing an event invalidates every cached list page (version bump)", async () => {
    await getList(); // cached
    await patchEvent({ name: "Renamed" });

    const res = await getList();
    expect(res.headers["x-cache"]).toBe("MISS");
    expect(res.body.data.events[0].name).toBe("Renamed");
  });

  it("a newly published event appears in the list immediately", async () => {
    const before = await getList();
    expect(before.body.data.pagination.total).toBe(1);

    const created = await api()
      .post("/api/events")
      .set("Authorization", `Bearer ${organiserToken}`)
      .send({
        name: "Brand New",
        venueName: "Hall",
        startsAt: new Date(Date.now() + 7 * 864e5).toISOString(),
        onSaleAt: new Date(Date.now() - 3600e3).toISOString(),
        sections: [{ name: "A", rows: 1, seatsPerRow: 2, priceMinor: 100 }],
      });
    expect(created.status).toBe(201);
    await patchEvent({ status: "published" }, created.body.data.id);

    const after = await getList();
    expect(after.body.data.pagination.total).toBe(2);
  });
});

describe("what is NEVER cached", () => {
  it("seat status: a hold is visible immediately, and no seat key exists in Redis", async () => {
    await api().get(`/api/events/${eventId}/seats`); // read once
    const customer = await createCustomer(pool);
    await holdSeatsViaApi(customer.token, eventId, [1]);

    const seats = await api().get(`/api/events/${eventId}/seats`);
    const seat1 = JSON.stringify(seats.body).includes('"held"');
    expect(seat1).toBe(true);
    // The only thing in Redis may be the /holds rate-limit counter (Day 10):
    // no seat data is ever stored there.
    const keys = await getRedis().keys("*");
    expect(keys.every((k) => k.startsWith("seatline:v1:rl:"))).toBe(true);
  });
});

describe("stampede protection", () => {
  const slowCountingLoader = () => {
    const loader = async () => {
      loader.calls += 1;
      await new Promise((r) => setTimeout(r, 100)); // a slow DB query
      return { loaded: true };
    };
    loader.calls = 0;
    return loader;
  };

  it("50 parallel requests on a cold key (same process): the loader runs ONCE", async () => {
    const loader = slowCountingLoader();
    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        getOrLoad("test:stampede:a", 60, loader),
      ),
    );

    expect(loader.calls).toBe(1);
    expect(results.every((r) => r.value.loaded)).toBe(true);
  });

  it("20 parallel requests as if from DIFFERENT instances (Redis lock only): loader runs ONCE", async () => {
    const loader = slowCountingLoader();
    await Promise.all(
      Array.from({ length: 20 }, () =>
        getOrLoad("test:stampede:b", 60, loader, { coalesce: false }),
      ),
    );
    expect(loader.calls).toBe(1);
  });

  it("the lock is released only by its owner (Lua compare-and-delete)", async () => {
    expect(await acquireLock("test:lock", "token-a")).toBe(true);
    expect(await acquireLock("test:lock", "token-b")).toBe(false); // NX

    expect(await releaseLock("test:lock", "token-b")).toBe(0); // not ours
    expect(await getRedis().get("test:lock")).toBe("token-a");
    expect(await releaseLock("test:lock", "token-a")).toBe(1);
    expect(await getRedis().exists("test:lock")).toBe(0);
  });

  it("50 parallel HTTP GETs on a cold event all succeed with the same data", async () => {
    const responses = await Promise.all(
      Array.from({ length: 50 }, () => getEvent()),
    );
    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect(new Set(responses.map((r) => r.body.data.id)).size).toBe(1);
  });
});

describe("fail open: Redis is down", () => {
  it("reads and writes still work from Postgres, fast", async () => {
    // Point the app at a port where nothing listens.
    const deadClient = new Redis({
      host: "127.0.0.1",
      port: 1,
      ...REDIS_OPTIONS,
    });
    deadClient.on("error", () => {});
    deadClient.connect().catch(() => {});
    setRedis(deadClient);
    try {
      const started = Date.now();
      const list = await getList();
      const detail = await getEvent();
      const patch = await patchEvent({ name: "Edited while Redis is down" });
      const after = await getEvent();

      expect(list.status).toBe(200);
      expect(detail.status).toBe(200);
      expect(detail.headers["x-cache"]).toBe("MISS");
      expect(patch.status).toBe(200);
      expect(after.body.data.name).toBe("Edited while Redis is down");
      expect(Date.now() - started).toBeLessThan(3000); // no hanging
    } finally {
      deadClient.disconnect();
      setRedis(testRedis.client);
    }
  });
});

describe("price_from_minor (Day 13, frontend)", () => {
  it("list and detail carry the lowest seat price, cached under the v2 keys", async () => {
    await pool.query(
      `UPDATE event_seats SET price_minor = 7500 WHERE event_id = $1 AND seat_id = 3`,
      [eventId],
    );

    const list = await getList();
    const detail = await getEvent();

    expect(list.body.data.events[0].price_from_minor).toBe(7500);
    expect(detail.body.data.price_from_minor).toBe(7500);
    expect(eventKey(eventId)).toMatch(/^seatline:v2:event:/);
    expect(await getRedis().exists(eventKey(eventId))).toBe(1);
    // the cached copy has it too
    expect((await getEvent()).body.data.price_from_minor).toBe(7500);
  });

  it("does NOT contain seat counts (seat state is never cached, decision 19)", async () => {
    const { body } = await getEvent();
    expect(Object.keys(body.data).some((k) => k.startsWith("seats_"))).toBe(
      false,
    );
  });
});
