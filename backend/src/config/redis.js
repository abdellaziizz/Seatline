// Dependency injection point for Redis (same pattern as config/db.js).
// Redis is a CACHE here: every caller must keep working when it is down
// (fail open). So the client is configured to fail FAST instead of waiting.
import Redis from "ioredis";
import config from "./config.js";
import { logger } from "../log.js";

let redisClient = null;

// Shared options: also used by the test setup, so tests behave like prod.
export const REDIS_OPTIONS = {
  lazyConnect: true, // don't connect at import time (tests inject their own)
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false, // commands fail fast instead of waiting forever while redis is down
  commandTimeout: 500, // ms: a slow cache must not make the API slow
  connectTimeout: 2000,
};

// Log connection errors at most once every 30s (ioredis retries in a loop).
let lastErrorLog = 0;
const onError = (err) => {
  const now = Date.now();
  if (now - lastErrorLog > 30_000) {
    lastErrorLog = now;
    logger.warn({ err: err.message }, "redis unavailable (cache fails open)");
  }
};

// Wire up a client: error listener (an 'error' event without a listener is
// noisy) + start connecting in the background.
export const prepareClient = (client) => {
  client.on("error", onError);
  if (client.status === "wait") client.connect().catch(() => {});
  return client;
};

const createDefaultClient = () =>
  prepareClient(
    new Redis({
      host: config.redis.host,
      port: Number(config.redis.port),
      password: config.redis.password,
      ...REDIS_OPTIONS,
    }),
  );

// Lazy: the default client is only created when something actually needs it.
const getRedis = () => {
  if (!redisClient) redisClient = createDefaultClient();
  return redisClient;
};

// Inject a client (tests). Pass null to go back to "create default on demand".
const setRedis = (client) => {
  redisClient = client;
};

// Close the current client (server shutdown, tests).
const closeRedis = async () => {
  if (!redisClient) return;
  const client = redisClient;
  redisClient = null;
  // quit() needs a live connection; disconnect() always works.
  if (client.status === "ready") await client.quit().catch(() => {});
  else client.disconnect();
};

export { getRedis, setRedis, closeRedis };
export default { getRedis, setRedis, closeRedis };
