// Day 10: Lua sliding-window rate limiter.
// Part 1 uses a tiny Express app with a SMALL window (1 s) to test the
// algorithm itself. Part 2 tests the real /holds routes. The last test stops
// the Redis container (spec: "test it by stopping the Redis container").
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import Redis from "ioredis";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import { startTestRedis, stopTestRedis } from "../setup/redis.js";
import { setRedis, REDIS_OPTIONS } from "../../src/config/redis.js";
import rateLimit from "../../src/middlewares/rateLimit.js";
import errorHandler from "../../src/controllers/errorHandler.js";
import config from "../../src/config/config.js";
import createTestUser from "../helpers/createTestUser.js";
import createTestEvent from "../helpers/createTestEvent.js";
import createTestSeats from "../helpers/createTestSeats.js";
import { createCustomer } from "../helpers/scenario.js";
import api from "../helpers/api.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let testDatabase;
let testRedis;
let pool;

// A tiny app: the limiter in front of a handler that just says OK.
// The client is chosen with the X-Client header.
const miniApp = (options) => {
  const app = express();
  app.get(
    "/",
    rateLimit({
      name: `test-${crypto.randomUUID()}`, // fresh keys for every app
      keyFn: (req) => req.get("x-client") ?? "anonymous",
      ...options,
    }),
    (_req, res) => res.json({ ok: true }),
  );
  app.use(errorHandler);
  return app;
};

const deadRedis = () => {
  const client = new Redis({ host: "127.0.0.1", port: 1, ...REDIS_OPTIONS });
  client.on("error", () => {});
  client.connect().catch(() => {});
  return client;
};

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
  setRedis(testRedis.client);
  if (testRedis.client.status === "ready") await testRedis.client.flushall();
});

describe("the sliding-window algorithm (limit 3 per 1 s)", () => {
  it("allows `limit` requests, then 429 with Retry-After and RateLimit headers", async () => {
    const app = miniApp({ limit: 3, windowMs: 1000 });
    const statuses = [];
    const remaining = [];
    for (let i = 0; i < 3; i++) {
      const res = await request(app).get("/").set("X-Client", "a");
      statuses.push(res.status);
      remaining.push(res.headers["ratelimit-remaining"]);
    }
    const blocked = await request(app).get("/").set("X-Client", "a");

    expect(statuses).toEqual([200, 200, 200]);
    expect(remaining).toEqual(["2", "1", "0"]);
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("RATE_LIMITED");
    expect(blocked.headers["retry-after"]).toBe("1"); // whole seconds, >= 1
    expect(blocked.headers["ratelimit-limit"]).toBe("3");
  });

  it("each client has its own budget", async () => {
    const app = miniApp({ limit: 1, windowMs: 1000 });
    expect((await request(app).get("/").set("X-Client", "a")).status).toBe(200);
    expect((await request(app).get("/").set("X-Client", "a")).status).toBe(429);
    expect((await request(app).get("/").set("X-Client", "b")).status).toBe(200);
  });

  it("it SLIDES: old requests leave the window one by one (not a fixed reset)", async () => {
    const app = miniApp({ limit: 3, windowMs: 1000 });
    const hit = () => request(app).get("/").set("X-Client", "a");

    await hit(); // t = 0
    await hit(); // t = 0
    await sleep(600);
    await hit(); // t = 600  -> 3 in the window
    expect((await hit()).status).toBe(429); // full

    await sleep(500); // t = 1100: the two t=0 requests slid out, t=600 is still in
    expect((await hit()).status).toBe(200);
    expect((await hit()).status).toBe(200);
    expect((await hit()).status).toBe(429); // 600 + 2 new = 3 again
  });

  it("ATOMIC: 50 parallel requests with limit 10 -> exactly 10 get through", async () => {
    const app = miniApp({ limit: 10, windowMs: 5000 });
    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        request(app).get("/").set("X-Client", "burst"),
      ),
    );
    const ok = results.filter((r) => r.status === 200).length;
    const limited = results.filter((r) => r.status === 429).length;

    expect(ok).toBe(10);
    expect(limited).toBe(40);
  });

  it("EVALSHA recovers from NOSCRIPT (Redis lost its scripts)", async () => {
    const app = miniApp({ limit: 5, windowMs: 1000 });
    expect((await request(app).get("/")).status).toBe(200);
    await testRedis.client.script("FLUSH"); // like a Redis restart
    expect((await request(app).get("/")).status).toBe(200);
  });

  it("Redis down: fail OPEN lets requests through, fail CLOSED answers 503", async () => {
    const dead = deadRedis();
    setRedis(dead);
    try {
      const open = await request(miniApp({ limit: 1, windowMs: 1000 })).get(
        "/",
      );
      const closed = await request(
        miniApp({ limit: 1, windowMs: 1000, failMode: "closed" }),
      ).get("/");

      expect(open.status).toBe(200);
      expect(closed.status).toBe(503);
      expect(closed.body.code).toBe("RATE_LIMITER_UNAVAILABLE");
    } finally {
      dead.disconnect();
      setRedis(testRedis.client);
    }
  });
});

describe("the real /holds routes", () => {
  const LIMIT = config.rateLimit.holds.limit;
  let eventId;
  let customer;
  let other;

  beforeEach(async () => {
    await resetDatabase(pool);
    const organiserId = await createTestUser(pool, { role: "organiser" });
    eventId = await createTestEvent(pool, { organiserId });
    await createTestSeats(pool, eventId, 20);
    customer = await createCustomer(pool);
    other = await createCustomer(pool);
  });

  // An INVALID body is enough: the limiter runs before validation, so every
  // attempt counts (and no seats are touched).
  const attempt = (token) => {
    const req = api().post(`/api/events/${eventId}/holds`);
    if (token) req.set("Authorization", `Bearer ${token}`);
    return req.send({ seatIds: [] });
  };

  it(`a logged-in user gets ${LIMIT} attempts, then 429 + Retry-After`, async () => {
    for (let i = 0; i < LIMIT; i++) {
      expect((await attempt(customer.token)).status).toBe(400); // validation
    }
    const blocked = await attempt(customer.token);

    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    expect(Number(blocked.headers["retry-after"])).toBeLessThanOrEqual(
      config.rateLimit.holds.windowSeconds,
    );
  });

  it("keyed by USER: another user is not affected", async () => {
    for (let i = 0; i <= LIMIT; i++) await attempt(customer.token);
    expect((await attempt(customer.token)).status).toBe(429);
    expect((await attempt(other.token)).status).toBe(400);
  });

  it("anonymous requests are limited by IP (before auth runs)", async () => {
    for (let i = 0; i < LIMIT; i++) {
      expect((await attempt()).status).toBe(401);
    }
    expect((await attempt()).status).toBe(429);
  });

  it("a forged token does not get its own budget (it counts as the IP)", async () => {
    for (let i = 0; i < LIMIT; i++) await attempt(); // use up the IP budget
    const forged = await attempt("eyJhbGciOiJIUzI1NiJ9.eyJpZCI6Inh4In0.bad");
    expect(forged.status).toBe(429);
  });

  it("DELETE /api/holds/:id shares the same /holds budget", async () => {
    for (let i = 0; i < LIMIT; i++) await attempt(customer.token);
    const del = await api()
      .delete(`/api/holds/${crypto.randomUUID()}`)
      .set("Authorization", `Bearer ${customer.token}`);
    expect(del.status).toBe(429);
  });

  it("a normal hold still works and carries the RateLimit headers", async () => {
    const res = await api()
      .post(`/api/events/${eventId}/holds`)
      .set("Authorization", `Bearer ${customer.token}`)
      .send({ seatIds: [1, 2] });

    expect(res.status).toBe(201);
    expect(res.headers["ratelimit-limit"]).toBe(String(LIMIT));
    expect(res.headers["ratelimit-remaining"]).toBe(String(LIMIT - 1));
  });

  // Keep this LAST: it stops the Redis container for real.
  it("SPEC: stop the Redis container -> /holds fails OPEN, holds still work", async () => {
    await testRedis.container.stop();

    const res = await api()
      .post(`/api/events/${eventId}/holds`)
      .set("Authorization", `Bearer ${customer.token}`)
      .send({ seatIds: [3] });

    expect(res.status).toBe(201); // Postgres still guards the seats
    expect(res.headers["ratelimit-limit"]).toBeUndefined(); // limiter skipped
  });
});
