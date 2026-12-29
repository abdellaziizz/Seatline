import { describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "../test/server.js";
import {
  ApiError,
  get,
  request,
  setSessionExpiredHandler,
  toApiError,
} from "./client.js";
import { setToken } from "../auth/session.js";

describe("toApiError (parsing the backend's error body)", () => {
  it("keeps status, code, message and details; never the stack", () => {
    const err = toApiError(409, {
      status: "fail",
      code: "SEATS_UNAVAILABLE",
      message: "Some seats are unavailable",
      details: { unavailableSeatIds: [7] },
      stack:
        "Error: Some seats are unavailable\n    at /home/someone/holdService.js:30",
    });

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 409,
      code: "SEATS_UNAVAILABLE",
      message: "Some seats are unavailable",
      details: { unavailableSeatIds: [7] },
    });
    expect(JSON.stringify(err)).not.toContain("holdService");
    expect(Object.values(err).join(" ")).not.toContain("holdService");
  });

  it("retryAfterSeconds from details first, then from the Retry-After header", () => {
    const headers = new Headers({ "Retry-After": "40" });
    expect(
      toApiError(
        429,
        { code: "RATE_LIMITED", details: { retryAfterSeconds: 12 } },
        headers,
      ).retryAfterSeconds,
    ).toBe(12);
    expect(
      toApiError(429, { code: "RATE_LIMITED" }, headers).retryAfterSeconds,
    ).toBe(40);
    expect(
      toApiError(429, { code: "RATE_LIMITED" }, new Headers())
        .retryAfterSeconds,
    ).toBeUndefined();
  });

  it("a non-JSON body (proxy error page) still gives a readable message", () => {
    const err = toApiError(502, null);
    expect(err.code).toBeUndefined();
    expect(err.message).toMatch(/not reachable/i);
  });

  it("a 500 never shows the raw server text (dev sends the database's)", () => {
    const err = toApiError(500, {
      status: "error",
      code: "23001",
      message:
        'update or delete on table "events" violates RESTRICT setting of foreign key constraint',
    });
    expect(err.message).toBe(
      "Something went wrong on our side. Please try again.",
    );
  });

  it("a Redis 503 without a code keeps the server message", () => {
    const err = toApiError(503, {
      status: "error",
      message: "Redis service is currently unavailable",
    });
    expect(err.status).toBe(503);
    expect(err.code).toBeUndefined();
    expect(err.message).toBe("Redis service is currently unavailable");
  });
});

describe("request()", () => {
  it("unwraps { status, data } and sends the Bearer token when signed in", async () => {
    setToken("token-123");
    let auth;
    server.use(
      http.get("*/api/orders", ({ request: req }) => {
        auth = req.headers.get("authorization");
        return HttpResponse.json({ status: "success", data: { orders: [] } });
      }),
    );

    expect(await get("/api/orders")).toEqual({ orders: [] });
    expect(auth).toBe("Bearer token-123");
  });

  it("no token -> no Authorization header", async () => {
    let auth = "unset";
    server.use(
      http.get("*/api/events", ({ request: req }) => {
        auth = req.headers.get("authorization");
        return HttpResponse.json({ status: "success", data: {} });
      }),
    );
    await get("/api/events");
    expect(auth).toBeNull();
  });

  it("accepts an empty 204", async () => {
    server.use(
      http.delete(
        "*/api/events/1",
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    const res = await request("/api/events/1", { method: "DELETE" });
    expect(res.status).toBe(204);
    expect(res.data).toBeUndefined();
  });

  it("sends JSON bodies and exposes response headers (Idempotent-Replayed)", async () => {
    let body;
    server.use(
      http.post("*/api/orders", async ({ request: req }) => {
        body = await req.json();
        return HttpResponse.json(
          { status: "success", data: { order: { id: "o1" } } },
          { status: 200, headers: { "Idempotent-Replayed": "true" } },
        );
      }),
    );
    const res = await request("/api/orders", {
      method: "POST",
      body: { holdId: "h1" },
    });
    expect(body).toEqual({ holdId: "h1" });
    expect(res.headers.get("Idempotent-Replayed")).toBe("true");
  });

  it("a network failure becomes ApiError status 0 NETWORK_ERROR", async () => {
    server.use(http.get("*/api/events", () => HttpResponse.error()));
    await expect(get("/api/events")).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });

  it("401 with a session code calls the session handler; INVALID_CREDENTIALS does not", async () => {
    const handler = vi.fn();
    const unsubscribe = setSessionExpiredHandler(handler);
    server.use(
      http.get("*/api/orders", () =>
        HttpResponse.json(
          { code: "TOKEN_EXPIRED", message: "expired" },
          { status: 401 },
        ),
      ),
      http.post("*/api/auth/login", () =>
        HttpResponse.json(
          { code: "INVALID_CREDENTIALS", message: "nope" },
          { status: 401 },
        ),
      ),
    );

    await expect(get("/api/orders")).rejects.toMatchObject({
      code: "TOKEN_EXPIRED",
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][1]).toEqual({ path: "/api/orders" });

    await expect(
      request("/api/auth/login", { method: "POST", body: {} }),
    ).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
    expect(handler).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
