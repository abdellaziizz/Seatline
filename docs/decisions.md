1.Scope the key per user: UNIQUE(user_id, idempotency_key).
This answers the Day 2 question. The client generates the keys.
If keys were global, user A could send a key that user B already used, and the server might hand back B's order.
That would leak data. Always look keys up with WHERE user_id = $1 AND idempotency_key = $2.

2.Same key with a different body returns 422. Store a request_hash with the order. If a replay's hash doesn't match, the client misused the key, so reject it.

3.Status codes:
201 for a new order.
200 for a replay, plus the header Idempotent-Replayed: true.
400 if the header is missing.
409 if a hold is expired or gone.
404 if the hold belongs to someone else. Don't reveal that it exists.

4.Which failures are stored and which roll back.
Errors (validation, missing key, expired/foreign hold, 422) throw inside the transaction -> everything rolls back, including the key.
A retry with that key runs again from scratch, which is what you want after a fixable failure.
A DECLINED payment is not an error, it is a real outcome: the service RETURNS (does not throw), so the failed order + failed payment are committed.

5.What happens to seats at checkout (Day 7: synchronous fake payment, charged inside the checkout transaction).
A.On success: order paid (paid_at set), tickets created, seats sold, hold converted, payment succeeded. Response 201.
B.On decline: order failed (failure_reason = 'payment_declined'), payment failed, no tickets, hold RELEASED and its seats back to available. Response 201 (an order resource was created; its status says it failed).
Why release instead of keeping the hold: orders has UNIQUE(hold_id), so a hold that already has a (failed) order can never get a second order. Keeping it would only block the seats until expiry.

6.After a decline, the key is used up.
Retrying with the same key replays the failed order (200). To try again the client must create a new hold and send a NEW key.

7.Concurrency: two parallel requests with the same key.
Both miss the first findOrderByKey. One locks the hold (FOR UPDATE), the other waits.
The winner commits (hold converted). The loser's FOR UPDATE re-checks the row -> no longer 'active' -> no hold.
Before answering 409, the loser runs findOrderByKey AGAIN: a new statement in READ COMMITTED sees the winner's commit -> replay 200.
ON CONFLICT (user_id, idempotency_key) DO NOTHING is the second safety net (no row returned -> re-read and replay).
Tested in orders.test.js ("two parallel requests with the same key").

8.request_hash is internal: it is stripped from every response (toPublicOrder).

Day 8 will replace 5A/5B with an asynchronous provider + webhook.

--- Day 8: asynchronous payment (Step 0 decisions) ---

9. Checkout response is 202 Accepted with order.status = 'pending'.
   The payment result is not known yet; it arrives later by webhook. A replay is still 200 + Idempotent-Replayed.

10. Payment window. At checkout the hold AND its seats (holds.expires_at + event_seats.held_until)
    are extended to app_now() + PAYMENT_WINDOW_SECONDS (default 600). Both must move together,
    because lazy expiry checks event_seats.held_until.

11. The webhook only knows providerPaymentId. Everything else is rebuilt from the DB:
    payment -> payment.order_id -> order (FOR UPDATE) -> hold_id/user_id/event_id -> order_items (seat ids).
    Never trust the orderId inside the payload.

12. State machine: only pending -> paid and pending -> failed. An event for an order that is
    not pending is acknowledged (200) and changes nothing.

13. Duplicates: webhook_events UNIQUE(provider, provider_event_id) + ON CONFLICT DO NOTHING.
    A duplicate returns 200 (a real provider retries every non-2xx).
    Unknown payment -> 404 and ROLLBACK (the event row too), so the provider's retry can succeed later.

14. The webhook is delivered AFTER the checkout transaction commits; before COMMIT the
    webhook's transaction could not see the payment row.

15. Signature: HMAC-SHA256 over `${t}.${rawBody}` (raw bytes, express.raw), compared with
    crypto.timingSafeEqual (length checked first). |now - t| > 5 minutes -> 401 (replay protection).

16. Late "succeeded" webhook (after the payment window).
    a) Seats NOT taken by anyone yet -> the payment still counts: order paid, tickets issued.
       (markSeatsSold checks hold_id + status, not held_until.)
    b) Some seats were taken by another hold -> sell NOTHING: order failed ('seats_lost'),
       payment 'refunded', hold released. The check (lockHeldSeatsOfHold, FOR UPDATE) runs
       BEFORE selling: selling first would leave the other seats 'sold' with no ticket.
       The service RETURNS the failed order (never throws): the failure + refund must be committed.
    c) The order is already 'failed' (e.g. the sweeper timed it out) and the provider says it
       charged -> the event is ignored for the order, but the payment is marked 'refunded'.

17. Lock order and SKIP LOCKED.
    Every code path locks in the same order: hold -> order -> payment -> seats
    (checkout: hold -> seats; webhook: hold -> order -> payment -> seats; sweeper: hold -> order -> payment -> seats).
    Two paths that lock the same rows in opposite orders can deadlock (Postgres aborts one with 40P01).
    The sweeper claims holds with FOR UPDATE SKIP LOCKED: rows locked by a checkout, a webhook or
    another sweeper are skipped (picked up next run), so the sweeper never blocks the app and two
    sweepers never sweep the same hold (tested: two parallel sweeps, each hold swept once).
    Correctness never depends on the sweeper: every query already treats expired holds as free.

18. The unique-ticket constraint (constraints.test.js).
    Removing tickets_event_seat_key makes the "same seat twice" tests fail: the DEMO test shows
    two tickets for one seat once the constraint is dropped (inside a rolled-back transaction).
    It is the last line of defence: even if every application check had a bug, the database
    refuses to sell a seat twice.

--- Day 9: Redis cache-aside ---

19. What is cached, and what never is.
    Cached: GET /api/events (list pages) and GET /api/events/:id (detail).
    NEVER cached: seats, holds, orders, payments. Seat state changes every second; a stale
    "available" would sell a seat that is gone. Postgres is the only source of truth for them,
    and Redis is never used as the guard against double-selling.

20. Keys. seatline:v1:event:<id> and seatline:v1:events:list:<listVersion>:p=<page>:l=<limit>.
    "v1" is the key-format version: change it when the cached shape changes, so a deploy never
    reads data written by old code.
    The list has many keys (one per page/limit). Instead of finding and deleting them all (SCAN:
    slow, racy), every write INCRs seatline:v1:events:list:version. New reads use the new
    version, old keys become unreachable and expire by TTL.

21. TTL with jitter: EVENT_CACHE_TTL_SECONDS (60) + random 0..CACHE_JITTER_SECONDS (15).
    Keys written at the same moment would otherwise expire at the same moment, and every request
    would hit the database together.

22. On writes, DELETE the key, never UPDATE it.
    Two concurrent writers that SET the cache can finish in the wrong order and leave the OLDER
    value cached until the TTL ends. A delete is always safe: the next read loads fresh data
    from the database.

23. Write order: database FIRST, then delete the cache.
    Deleting first lets a read in between reload the OLD row into the cache.
    Even "DB first, then delete" has a tiny window (a slow read that loaded the old row stores it
    right after our delete); the short TTL bounds how long that can last.

24. Fail open. Any Redis error = cache miss: log (throttled) and serve from Postgres.
    The client fails FAST (enableOfflineQueue: false, commandTimeout 500 ms, maxRetriesPerRequest 1)
    so a dead Redis never makes the API slow. Invalidation errors never fail a write; the TTL
    repairs the cache. "Not found" is never cached (a new event would stay invisible).
    Tested: with Redis pointing at a dead port, list/detail/edit all still work in < 3 s.

25. Stampede protection (only one request rebuilds a cold key).
    a) In-process: a Map<key, Promise>; concurrent requests in one Node process share one load.
    b) Across instances: SET <key>:lock <random token> NX PX 3000. The winner loads + stores, then
       releases with a Lua compare-and-delete (delete only if the value is still OUR token: the
       lock may have expired and belong to someone else now). Losers poll the cache 10 x 50 ms,
       then load from the DB themselves; the lock never fails a request.
    Why this lock is fine here but NEVER for seats: Redis locks have no fencing token; a GC pause
    or a clock jump can make two processes both think they hold it (Kleppmann). For a cache the
    worst case is one extra DB query. For seats it would be a double sale, so seats are guarded by
    Postgres (atomic conditional UPDATE + UNIQUE(event_id, seat_id)).
    Tested: 50 parallel loads (one process) and 20 parallel loads (lock only) -> loader runs once.

--- Day 10: Lua sliding-window rate limiter ---

26. Algorithm: sliding window LOG in a Redis sorted set (backend/src/lua/slidingWindow.lua).
    One ZSET per client, each allowed request is a member scored by its time (ms). Per request:
    ZREMRANGEBYSCORE (drop entries older than the window) -> ZCARD (count) -> ZADD (if under the
    limit) -> PEXPIRE (an idle client's key disappears by itself).
    It runs as ONE Lua script, so it is atomic: nothing can run between "count" and "add".
    Without that, 50 parallel requests could all read "9 < 10" and all get in
    (tested: 50 parallel requests, limit 10 -> exactly 10 pass).
    The time comes from Redis (TIME), not from Node, so every API instance agrees on "now".
    Rejected requests are NOT recorded: a client that keeps hammering is limited, not locked out.
    The script is sent once with SCRIPT LOAD and then called with EVALSHA (only the 40-char SHA per
    request). If Redis lost it (restart, SCRIPT FLUSH) the call fails with NOSCRIPT -> load + retry.

27. Redis down on /holds -> FAIL OPEN (requests pass, a warning is logged).
    Why: the limiter protects the database from floods; it is NOT what keeps seats correct.
    Overselling is impossible either way (atomic conditional UPDATE + UNIQUE(event_id, seat_id)).
    Failing closed would turn a disposable component's outage into "nobody can buy tickets"
    during a flash sale. The cost of failing open: no flood protection until Redis is back.
    The middleware supports failMode "closed" (503) for endpoints where abuse is worse than
    downtime, e.g. a future login brute-force limiter.
    Tested by really stopping the Redis container: a hold still returns 201.

28. Limit: HOLD_RATE_LIMIT (10) per HOLD_RATE_WINDOW_SECONDS (60) per client, ONE budget shared by
    POST /events/:id/holds and DELETE /holds/:id. Over the limit: 429 + Retry-After (seconds until
    the oldest request leaves the window), plus RateLimit-Limit / RateLimit-Remaining headers.

29. Key: a VALID JWT -> user id; otherwise the IP. The token is verified (signature, HS256) in the
    limiter itself, without a DB lookup: a forged token falls back to the IP, so it cannot get a
    fresh budget or spend someone else's. The limiter runs BEFORE auth, so anonymous floods are
    rejected before each costs a JWT verify + DB lookup.
    Behind a reverse proxy (Caddy, later), set app.set("trust proxy", ...) or every client looks
    like the proxy's IP and shares one budget.

30. Sliding window vs token bucket (challenge 5).
    - Fixed window (count per minute, reset at :00): simple, but allows 2x the limit at the edge
      (10 at 0:59 + 10 at 1:00).
    - Sliding window LOG (ours): exact "at most N in any window", no edge burst. Memory is O(N)
      per client (one entry per request): fine for small N like 10.
    - Sliding window COUNTER: approximates the log with two fixed-window counters weighted by
      overlap; O(1) memory, slightly inexact.
    - Token bucket: a bucket of `capacity` tokens refilled at `rate`/s; each request takes one.
      Allows short bursts up to capacity while enforcing an average rate; O(1) memory (tokens +
      last refill time). Better when bursts are fine but the long-run rate matters (APIs, quotas).
    For holds we want a hard "no more than N per window per user" during a flash sale, with small N,
    so the exact sliding log is the clearest choice.

31. Tests never touch the developer's local Redis: vitest.setup.js points REDIS_HOST at a host that
    does not exist (like DB_HOST). Test files that need Redis inject a Testcontainers client.

## Day 11: query plans and metrics

32. Seat map: `random_page_cost = 1.1` for the database (migration 0002), not a query rewrite.
    With the default 4 (spinning disks) the planner sorted 5,000 rows by text in `en_US.utf8`
    instead of reading them in order from `event_seats_position_key`. The locale-aware sort is far
    more expensive than the cost model assumes. With 1.1 (SSD / cached) it picks the ordered index
    scan: 5.1 -> 1.3 ms in the database, 11.6 -> 7.0 ms round trip. Rejected alternatives:
    `enable_*` switches (they hit every query on the connection), `COLLATE "C"` (still sorts),
    and `ORDER BY seat_id` (changes the API's order). Details: [explain.md](explain.md).
    Applies to new connections: restart the API after migrating.

33. Dropped `event_seats_held_until_idx`. The planner did use it, but only BitmapAnd-ed every held
    seat with `hold_id_idx`, which already finds the exact rows. Without it the hold lookup is
    0.164 -> 0.103 ms, and hold/release writes are ~10% cheaper. "An index has scans" is not
    proof it helps: compare the plans with and without it.

34. Seat updates are never HOT: a hold changes `hold_id`, which is indexed (and must be, for the
    lookups above). The `fillfactor = 85` comment in 0001 is therefore wrong. 0001 is applied, so
    it is not edited; the comment is corrected in explain.md instead.

35. Metrics (prom-client, `GET /metrics`, all names prefixed `seatline_`):
    - `http_request_duration_seconds` histogram, labels method / route / status_code. `route` is
      the matched PATTERN (`/api/events/:id`), never the URL: one series per id would blow up
      Prometheus. Unmatched URLs and the 404 catch-all share the single label `unmatched`. The
      pattern is captured when Express assigns `req.route`, because by 'finish' Express has
      already reset `req.baseUrl` on error paths.
    - `holds_total{result=succeeded|conflicted}`: conflicts are the flash-sale signal. Succeeded
      is counted after COMMIT, so a failed commit isn't counted.
    - `sweeper_released_total{kind=holds|seats|orders}`, `sweeper_runs_total{outcome}`,
      `rate_limited_total{limiter}`, `cache_requests_total{cache,result=hit|miss}`.
    - Default process metrics (CPU, memory, event-loop lag, GC).
    Label values are always from a small fixed set: no user ids, event ids or URLs.

36. `/metrics` is protected by `METRICS_TOKEN` (Bearer) when it is set. Metrics reveal traffic and
    internals. Without the variable (dev) it is open. In production, set the token, or keep the
    endpoint off the public proxy entirely. It is mounted before the JSON/helmet stack and is not
    itself timed or rate-limited.

## Day 12: load test

37. The load test runs the REAL app against throwaway containers, started by one command
    (`npm run load:test`). It never runs against the dev database: it seeds thousands of users
    and orders. Correctness is judged by querying Postgres after the run (sold seats, tickets,
    duplicates, orders, holds), not by the k6 counters alone. The client's view and the database
    must agree.
    Bottleneck: during the burst the API's event loop is 100% busy, and changing the pg pool size
    (10 / 20 / 50) moves the hold p95 by less than 10%. So the limit is the single Node.js process,
    not Postgres. The fix is more processes (cluster / replicas), which is safe because no state
    lives in process memory. Not done yet: one process already meets the target at 1,200 buyers.

38. 409 and 429 count as SUCCESSFUL responses in k6 (`expectedStatuses`). In a flash sale "seat
    taken" and "slow down" are correct answers, so `http_req_failed` stays a real failure signal
    (5xx, timeouts). Correctness (exactly N sold, 0 duplicates) and the latency target
    (hold p95 < 2 s) are reported separately: the 5,000-buyer run is correct but misses the
    latency target.

## Day 13: API additions for the frontend

39. `display_name` is returned by register, login and the new `GET /api/auth/me` (protected). `/me`
    turns a saved token back into a user after a page refresh. It returns the row `protect`
    already loaded, so it costs no extra query. `password_hash` is still selected only by
    `findUserByEmail` and removed in the login controller.

40. `GET /api/orders?page&limit`: the caller's orders, newest first (`orders_user_id_idx`), with
    the same pagination shape as events. The list and `GET /api/orders/:id` use one read model:
    - an explicit column list, so `idempotency_key`, `request_hash` and `user_id` are never
      selected;
    - an `event` summary `{ id, name, venue_name, starts_at }`;
    - each item and ticket carries `section`, `row` and `number`, joined from `event_seats`
      (seat positions never change after creation).
    `toPublicOrder` now strips `idempotency_key` as well, so checkout responses don't echo it.
    The client chose the key and already has it. The checkout transaction itself is unchanged.

41. `GET /api/events/mine` and `/api/events/mine/:id` (organiser only): own events in EVERY
    status, with live seat counts from `event_seats_effective` (lazy expiry applied, so an
    expired hold already counts as available, without the sweeper) and revenue from PAID orders
    only. Never cached: these numbers change with every hold. Both are declared before `/:id`,
    otherwise Express matches "mine" as an id. Another organiser's event gives 404, as PATCH and
    DELETE do.

42. Sections are not stored: `createEvent` expands them into seats. `/mine/:id` rebuilds them
    from the seats, grouped by section and ordered by the lowest `seat_id` (creation order):
    `rows = COUNT(DISTINCT row)`, `seats_per_row = MAX(number)`, `price_minor`, `seat_count`. The
    edit page shows them read-only: seats and prices cannot change after creation. Currency is
    read-only there too: `updateEvent` does not write it (prices are stored in that currency).

43. `price_from_minor` (lowest seat price) is added to the public list and detail. Prices never
    change after creation, so it is safe to cache. The cache prefix moves to `seatline:v2`, so
    no old cached object without the field is ever served after a deploy. Seat COUNTS are
    deliberately NOT added to public events: seat state is never cached (decision 19). The
    frontend computes "seats left" from the uncached seat map.

44. `npm run dev` (nodemon) and `npm start`. nodemon watches `backend/src` and `.env` only, and
    ignores `frontend/`, `docs/` and the test, load and bench folders.

45. Deleting an event that has orders returns 422 `BAD_REFERENCE`, as intended. Before this fix
    it returned 500. `orders.event_id` is `ON DELETE RESTRICT`, and Postgres reports a RESTRICT
    violation as SQLSTATE `23001` (restrict_violation), not `23503` (foreign_key_violation, which
    is what NO ACTION gives). The error handler only mapped 23503. Both now map to 422
    `BAD_REFERENCE`. The organiser should cancel the event instead: orders and tickets are kept.

## Phase 5: system dashboard

46. `GET /api/system/summary` (public, never cached: `Cache-Control: no-store`) gives the
    dashboard a few SAFE totals, read from the prom-client registry of this process: request
    count, 5xx count and rate, p95 latency, cache hits / misses / hit rate, holds succeeded /
    conflicted, rate-limited count, plus the active hold count (one COUNT on the partial index
    `holds_active_expires_idx`, with lazy expiry: an expired hold is not active).
    - `/metrics` and `METRICS_TOKEN` are never exposed to the browser. The summary has no label
      values (routes, methods), no process data and no ids: only sums.
    - p95 is estimated like Prometheus' `histogram_quantile`: linear interpolation inside the
      bucket that holds the rank. The summary also returns the cumulative bucket counts, so the
      dashboard can estimate p95 between two of its own samples (deltas). Otherwise the chart
      would only show the p95 since the API started.
    - The totals leave out `/api/system/summary` and `/health`. An open dashboard polls both
      every 5 s and would otherwise measure itself. `/metrics` was never timed (decision 36).
    - The totals are per process and start at 0 when the API restarts. With several API
      processes each would report its own; Prometheus (`/metrics`) stays the real monitoring.

## Phase 6: deploy settings

47. Three settings for a deployed demo; the defaults keep local development as it was.
    - `HOST` (default `127.0.0.1`): the interface to listen on. In a container behind a reverse
      proxy use `0.0.0.0`. Never expose the port itself; the proxy is the only way in.
    - `TRUST_PROXY` (default: none): Express `trust proxy` as a HOP COUNT, e.g. `1` for one
      Caddy in front. Then `req.ip` is the client from `X-Forwarded-For`, so anonymous rate
      limits are per client and not one budget for the proxy (decision 29). `true` is refused: it
      trusts any `X-Forwarded-For` a client sends, so anyone could fake their IP and get a fresh
      budget.
    - `FAKE_PROVIDER_ENABLED` (default: on in development, off otherwise): the fake provider
      posts its signed webhook to `APP_URL`. Before this setting it only did so in
      development, so on a deployed demo every order stayed pending and the sweeper then failed
      it. **Demo only**: with it on, every order is "paid" without real money, and the API logs
      a warning at startup in production. `APP_URL` must reach the API from itself (e.g.
      `http://127.0.0.1:3000`).
