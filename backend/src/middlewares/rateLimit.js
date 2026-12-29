// Sliding-window rate limiter backed by a Lua script in Redis.
//
//   rateLimit({ name, limit, windowMs, failMode, keyFn })
//
// - The script is loaded with SCRIPT LOAD and called with EVALSHA (only the
//   40-char SHA travels per request, not the whole script). If Redis forgot
//   it (restart, SCRIPT FLUSH) we get NOSCRIPT -> load it again and retry.
// - Over the limit -> 429 + Retry-After (seconds).
// - Redis down -> failMode decides (decision 27):
//     "open"   = let the request through (log a warning)
//     "closed" = 503, nothing gets through
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import jwt from "jsonwebtoken";
import { getRedis } from "../config/redis.js";
import config from "../config/config.js";
import { logger } from "../log.js";
import AppError from "../utils/appError.js";
import { rateLimitedTotal } from "../metrics/metrics.js";

const SCRIPT = fs.readFileSync(
  path.resolve(import.meta.dirname, "../lua/slidingWindow.lua"),
  "utf8",
);
// EVALSHA needs the SHA1 of the script; it is deterministic, so compute it
// here instead of keeping state per Redis client.
const SCRIPT_SHA = crypto.createHash("sha1").update(SCRIPT).digest("hex");

const runScript = async (redis, key, windowMs, limit) => {
  const member = `${Date.now()}-${crypto.randomUUID()}`;
  const args = [SCRIPT_SHA, 1, key, windowMs, limit, member];
  try {
    return await redis.evalsha(...args);
  } catch (err) {
    if (!String(err.message).includes("NOSCRIPT")) throw err;
    await redis.script("LOAD", SCRIPT); // returns the same SHA
    return redis.evalsha(...args);
  }
};

// Who is this client?
// A VALID token -> its user id (each user has their own budget).
// Otherwise -> the IP. We verify the signature here (cheap, no DB): a forged
// token must not let an attacker pick someone else's id or get a fresh budget.
// Behind a reverse proxy, set app.set("trust proxy", ...) so req.ip is the
// client, not the proxy (decision 29).
export const userOrIpKey = (req) => {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ")
    ? header.slice(7)
    : req.cookies?.jwt;
  if (token) {
    try {
      const payload = jwt.verify(token, config.jwtSecret, {
        algorithms: ["HS256"],
      });
      if (payload?.id) return `user:${payload.id}`;
    } catch {
      // invalid or expired -> treat as anonymous
    }
  }
  return `ip:${req.ip}`;
};

const rateLimit = ({
  name,
  limit,
  windowMs,
  failMode = "open",
  keyFn = userOrIpKey,
}) => {
  return async (req, res, next) => {
    const key = `seatline:v1:rl:${name}:${keyFn(req)}`;
    let result;
    try {
      result = await runScript(getRedis(), key, windowMs, limit);
    } catch (err) {
      logger.warn(
        { err: err.message, limiter: name, failMode },
        "rate limiter unavailable",
      );
      if (failMode === "closed") {
        return next(
          new AppError(
            "Service temporarily unavailable, try again shortly",
            503,
            "RATE_LIMITER_UNAVAILABLE",
          ),
        );
      }
      return next(); // fail open
    }

    const [allowed, remaining, retryAfterMs] = result.map(Number);
    res.set("RateLimit-Limit", String(limit));
    res.set("RateLimit-Remaining", String(remaining));
    if (allowed === 1) return next();

    rateLimitedTotal.inc({ limiter: name });
    const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
    res.set("Retry-After", String(retryAfterSeconds));
    const err = new AppError(
      "Too many requests, slow down",
      429,
      "RATE_LIMITED",
    );
    err.details = { retryAfterSeconds };
    return next(err);
  };
};

// The limiter for every /holds endpoint (one shared budget per client).
export const holdsRateLimit = rateLimit({
  name: "holds",
  limit: config.rateLimit.holds.limit,
  windowMs: config.rateLimit.holds.windowSeconds * 1000,
  failMode: "open",
});

export default rateLimit;
