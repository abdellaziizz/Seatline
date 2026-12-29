// Deploy settings (decision 47): HOST, TRUST_PROXY, FAKE_PROVIDER_ENABLED.
import { describe, it, expect, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";
import express from "express";
import request from "supertest";
import config, { parseTrustProxy } from "../../src/config/config.js";
import app from "../../src/app.js";
import fakeProvider from "../../src/service/fakeProvider.js";
import { userOrIpKey } from "../../src/middlewares/rateLimit.js";

const CONFIG_FILE = path.resolve(
  import.meta.dirname,
  "../../src/config/config.js",
);

// Load config.js in a fresh process with extra env vars; returns the result.
// The three settings are always passed (empty = default), so a developer's
// own .env can never change what these tests see.
const loadConfigWith = (extraEnv) =>
  spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { default: c } = await import(${JSON.stringify(CONFIG_FILE)});
       console.log(JSON.stringify({ host: c.host, trustProxy: c.trustProxy, fake: c.fakeProviderEnabled }));`,
    ],
    {
      env: {
        ...process.env,
        HOST: "",
        TRUST_PROXY: "",
        FAKE_PROVIDER_ENABLED: "",
        ...extraEnv,
      },
      encoding: "utf8",
    },
  );

describe("defaults keep local development as it was", () => {
  it("listens on 127.0.0.1, trusts no proxy, no fake webhooks in test", () => {
    expect(config.host).toBe("127.0.0.1");
    expect(config.trustProxy).toBe(false);
    expect(app.get("trust proxy")).toBe(false);
    expect(config.fakeProviderEnabled).toBe(false); // NODE_ENV=test
  });

  it("the fake provider is ON by default in development, OFF in production", () => {
    const dev = loadConfigWith({ NODE_ENV: "development" });
    const prod = loadConfigWith({ NODE_ENV: "production" });
    const prodDemo = loadConfigWith({
      NODE_ENV: "production",
      FAKE_PROVIDER_ENABLED: "true",
      HOST: "0.0.0.0",
      TRUST_PROXY: "1",
    });

    expect(JSON.parse(dev.stdout).fake).toBe(true);
    expect(JSON.parse(prod.stdout).fake).toBe(false);
    expect(JSON.parse(prodDemo.stdout)).toEqual({
      host: "0.0.0.0",
      trustProxy: 1,
      fake: true,
    });
  });
});

describe("empty values in .env (as in .env.example) mean the default", () => {
  it("starts with HOST=, TRUST_PROXY= and FAKE_PROVIDER_ENABLED=", () => {
    const result = loadConfigWith({ NODE_ENV: "production" });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      host: "127.0.0.1",
      trustProxy: false,
      fake: false,
    });
  });
});

describe("TRUST_PROXY", () => {
  it("parses a hop count or an Express preset; empty means none", () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy("")).toBe(false);
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy("1")).toBe(1);
    expect(parseTrustProxy("loopback")).toBe("loopback");
  });

  it('refuses "true": a client could fake its IP and get a fresh rate-limit budget', () => {
    const result = loadConfigWith({ TRUST_PROXY: "true" });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/TRUST_PROXY: use a hop count/);
  });

  it("with 1 hop, the rate limiter keys an anonymous client by ITS ip, not the proxy's", async () => {
    const probe = (trust) => {
      const small = express();
      small.set("trust proxy", parseTrustProxy(trust));
      small.get("/", (req, res) => res.json({ key: userOrIpKey(req) }));
      return request(small).get("/").set("X-Forwarded-For", "203.0.113.7");
    };

    const behindProxy = await probe("1");
    const direct = await probe(undefined);

    expect(behindProxy.body.key).toBe("ip:203.0.113.7");
    expect(direct.body.key).not.toContain("203.0.113.7"); // header ignored
  });
});

describe("FAKE_PROVIDER_ENABLED", () => {
  const original = config.fakeProviderEnabled;
  afterEach(() => {
    config.fakeProviderEnabled = original;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const deliver = () =>
    fakeProvider.deliverWebhook({
      providerPaymentId: "pay_1",
      orderId: "order_1",
      outcome: "succeeded",
      delayMs: 10,
    });

  it("on: posts the signed webhook to APP_URL", async () => {
    vi.useFakeTimers();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
    config.fakeProviderEnabled = true;

    deliver();
    await vi.advanceTimersByTimeAsync(20);

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`${config.appUrl}/api/webhooks/fakepay`);
    expect(init.headers["Fakepay-Signature"]).toMatch(/^t=\d+,v1=[0-9a-f]+$/);
  });

  it("off: sends nothing", async () => {
    vi.useFakeTimers();
    const fetch = vi.spyOn(globalThis, "fetch");
    config.fakeProviderEnabled = false;

    deliver();
    await vi.advanceTimersByTimeAsync(20);

    expect(fetch).not.toHaveBeenCalled();
  });
});
