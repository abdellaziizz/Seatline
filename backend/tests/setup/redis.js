// Starts a temporary Redis 8 container and INJECTS a client for it into the
// app (same idea as postgres.js + setPool).
import { RedisContainer } from "@testcontainers/redis";
import Redis from "ioredis";
import {
  setRedis,
  prepareClient,
  REDIS_OPTIONS,
} from "../../src/config/redis.js";

const startTestRedis = async () => {
  const container = await new RedisContainer("redis:8-alpine").start();
  const client = prepareClient(
    new Redis(container.getConnectionUrl(), REDIS_OPTIONS),
  );
  // wait until the connection is ready before tests start
  if (client.status !== "ready") {
    await new Promise((resolve, reject) => {
      client.once("ready", resolve);
      client.once("end", () => reject(new Error("redis did not connect")));
    });
  }
  setRedis(client);
  return { container, client };
};

const stopTestRedis = async ({ container, client } = {}) => {
  setRedis(null);
  if (client?.status === "ready") await client.quit().catch(() => {});
  else client?.disconnect();
  await container?.stop();
};

export { startTestRedis, stopTestRedis };
