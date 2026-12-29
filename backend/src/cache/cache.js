// Generic cache-aside helpers on top of Redis.
//
// RULES (decisions 19-25):
//  - FAIL OPEN: any Redis error -> behave like a cache miss, log, carry on.
//    The cache is an optimisation, never a dependency.
//  - TTL + random jitter: keys written together must not expire together.
//  - Stampede protection, two layers:
//      1. in-process coalescing (same Node process shares one load)
//      2. a short Redis lock SET NX PX (across API instances)
//    The lock is fine HERE because the worst case is one extra DB query.
//    It is NEVER used for seats (Postgres guards those).
import crypto from "node:crypto";
import { getRedis } from "../config/redis.js";
import { logger } from "../log.js";

const LOCK_TTL_MS = 3000; // a rebuild should never take longer than this
const WAIT_STEP_MS = 50; // losers poll the cache every 50ms...
const WAIT_STEPS = 10; // ...for at most 500ms, then load from the DB themselves

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const warn = (op, key, err) =>
  logger.warn({ op, key, err: err.message }, "cache error (fail open)");

// base 60, jitter 15 -> an INTEGER between 60 and 75 (Redis EX needs an integer)
export const ttlWithJitter = (baseSeconds, jitterSeconds) =>
  baseSeconds + Math.floor(Math.random() * (jitterSeconds + 1));

// null = miss (or Redis down)
export const getJson = async (key) => {
  try {
    const data = await getRedis().get(key);
    return data === null ? null : JSON.parse(data);
  } catch (err) {
    warn("get", key, err);
    return null;
  }
};

export const setJson = async (key, value, ttlSeconds) => {
  try {
    await getRedis().set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch (err) {
    warn("set", key, err);
  }
};

export const delKeys = async (...keys) => {
  if (keys.length === 0) return 0;
  try {
    return await getRedis().del(...keys);
  } catch (err) {
    warn("del", keys.join(","), err);
    return 0;
  }
};

// Version counter for a GROUP of keys (e.g. every page of the event list).
// Bumping it makes all old keys unreachable at once; their TTL removes them.
// null = Redis down -> the caller should skip the cache.
export const getVersion = async (key) => {
  try {
    return (await getRedis().get(key)) ?? "0";
  } catch (err) {
    warn("get-version", key, err);
    return null;
  }
};

export const bumpVersion = async (key) => {
  try {
    return await getRedis().incr(key);
  } catch (err) {
    warn("incr", key, err);
    return null;
  }
};

// ---------- the Redis lock ----------
// true = we own the lock, false = someone else does, null = Redis down
export const acquireLock = async (lockKey, token, ttlMs = LOCK_TTL_MS) => {
  try {
    return (await getRedis().set(lockKey, token, "PX", ttlMs, "NX")) === "OK";
  } catch (err) {
    warn("lock", lockKey, err);
    return null;
  }
};

// Delete the lock ONLY if it is still ours. A plain DEL could remove a lock
// that already expired and was taken by another process. GET + DEL must be
// atomic -> Lua script (runs in one step inside Redis).
const RELEASE_LOCK_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0`;

export const releaseLock = async (lockKey, token) => {
  try {
    return await getRedis().eval(RELEASE_LOCK_LUA, 1, lockKey, token);
  } catch (err) {
    warn("unlock", lockKey, err);
    return 0;
  }
};

// ---------- cache-aside with stampede protection ----------
const inflight = new Map(); // key -> Promise of the value being loaded

// Only one caller (per key, across instances) runs loader(); the others wait
// for its result in the cache. Never fails because of the lock.
const loadWithLock = async (key, ttlSeconds, loader) => {
  const lockKey = `${key}:lock`;
  const token = crypto.randomUUID();
  const locked = await acquireLock(lockKey, token);

  if (locked === false) {
    // Someone else is rebuilding: wait a little for their result...
    for (let i = 0; i < WAIT_STEPS; i++) {
      await sleep(WAIT_STEP_MS);
      const value = await getJson(key);
      if (value !== null) return value;
    }
    // ...they are slow or died: load ourselves (one extra query, still correct)
    return loader();
  }

  // locked === true (we rebuild) or null (Redis down: just load)
  try {
    const value = await loader();
    // Don't cache "not found": a new event would stay invisible for a TTL.
    if (value !== null && value !== undefined && locked) {
      await setJson(key, value, ttlSeconds);
    }
    return value;
  } finally {
    if (locked) await releaseLock(lockKey, token);
  }
};

// Returns { value, hit }. hit = true only when the value came from Redis.
// options.coalesce = false skips the in-process layer (tests use it to check
// the Redis lock alone, as if every call came from a different instance).
export const getOrLoad = async (
  key,
  ttlSeconds,
  loader,
  { coalesce = true } = {},
) => {
  const cached = await getJson(key);
  if (cached !== null) return { value: cached, hit: true };

  if (!coalesce) {
    return { value: await loadWithLock(key, ttlSeconds, loader), hit: false };
  }
  if (!inflight.has(key)) {
    const promise = loadWithLock(key, ttlSeconds, loader).finally(() =>
      inflight.delete(key),
    );
    inflight.set(key, promise);
  }
  return { value: await inflight.get(key), hit: false };
};
