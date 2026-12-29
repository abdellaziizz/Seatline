-- Sliding-window rate limiter (sliding LOG): one sorted set per client,
-- every allowed request is a member scored by its time in ms.
-- The whole script runs ATOMICALLY inside Redis: no other command can run
-- between "count" and "add", so N parallel requests can never all slip in.
--
-- KEYS[1] = the client's key            e.g. seatline:v1:rl:holds:user:<id>
-- ARGV[1] = window in ms                e.g. 60000
-- ARGV[2] = limit (requests per window) e.g. 10
-- ARGV[3] = unique member for this request (two requests in the same ms
--           must not overwrite each other)
-- Returns { allowed (1|0), remaining, retryAfterMs }

-- Redis' own clock, not the app's: every API instance sees the same "now"
-- (no clock skew between servers).
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)

local key = KEYS[1]
local window = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])

-- 1. drop entries that slid out of the window
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
-- 2. count what is left
local count = redis.call('ZCARD', key)

if count < limit then
  -- 3. add this request, 4. let an idle client's key disappear by itself
  redis.call('ZADD', key, now, ARGV[3])
  redis.call('PEXPIRE', key, window)
  return { 1, limit - count - 1, 0 }
end

-- Over the limit: rejected requests are NOT recorded (a client that keeps
-- hammering is not punished beyond the limit). Retry when the OLDEST entry
-- leaves the window.
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local retryAfter = tonumber(oldest[2]) + window - now
if retryAfter < 1 then retryAfter = 1 end
return { 0, 0, retryAfter }
