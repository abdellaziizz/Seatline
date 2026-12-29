# Load test: no overselling under a flash sale

**1,200 buyers hit "hold" in the same instant for 100 seats. Result: exactly 100 seats sold,
100 tickets, 0 duplicates.** At 5,000 buyers the result is the same, only slower.

```bash
npm run load:test                          # 1,200 buyers, 100 seats (needs Docker + k6)
npm run load:test -- --buyers 5000         # stress run
npm run load:test -- --live                # watch the k6 dashboard at http://127.0.0.1:5665
```

One command starts throwaway Postgres 18 and Redis 8 containers and the **real** API (with the
rate limiter, cache, sweeper and async signed payment webhooks). It seeds the event and buyers,
runs [k6](../backend/load/flashSale.k6.js), and then **asks Postgres** what was sold. The k6
counters are the client's view; the database is the truth.

## Results

| run | buyers per seat | sold | tickets | duplicates | hold p50 | hold p95 | report |
|---|---:|---:|---:|---:|---:|---:|---|
| 1,200 buyers × 100 seats | 12 | **100** | 100 | **0** | 779 ms | 1,169 ms | [table](loadtest/run-1200x100.md) · [graphs](loadtest/run-1200x100.html) |
| 5,000 buyers × 100 seats | 50 | **100** | 100 | **0** | 1,802 ms | 3,406 ms | [table](loadtest/run-5000x100.md) · [graphs](loadtest/run-5000x100.html) |

Both runs also check:
- every winner's checkout, **replayed with the same `Idempotency-Key`**, returned the same order;
- every order was paid by the HMAC-signed webhook;
- 0 requests failed (no 5xx, no timeouts);
- a bot sending 30 holds in a burst got 20 × `429` with `Retry-After`.

Each report lists the full set of invariants checked in Postgres.

The graphs are the k6 web dashboard exported to HTML. Download the file and open it in a browser.

## The scenario

1. **All buyers start at once.** k6 `per-vu-iterations`: one VU per buyer, one iteration each,
   started together. Buyer *i* targets seat `(i mod N) + 1`, so every seat has exactly `M / N`
   competitors at the same moment.
2. **Hold:** `POST /api/events/:id/holds`. The expected answers are `201` (won) or
   `409 SEATS_UNAVAILABLE` (lost). Anything else counts as `holds_unexpected` and fails the run.
3. **Checkout** with `Idempotency-Key`, sent **twice**: the first gives `202 pending`, the replay
   gives `200` with the same order id.
4. **Payment:** the fake provider posts a signed webhook about 2 s later. The buyer polls
   `GET /api/orders/:id` until it reads `paid`.
5. **Bot:** one extra user fires 30 holds in a burst (for a seat that does not exist, so it never
   takes a real seat) and gets `429` once it passes the limit of 10 per minute.

`409` and `429` are marked as *expected* statuses in k6 (`http.setResponseCallback`), so
`http_req_failed` only counts real failures.

## Why exactly N

- A hold is **one conditional `UPDATE`**:
  `... WHERE status = 'available' OR (status = 'held' AND held_until <= app_now())`.
  The competitors for a seat queue on its row lock. The first one updates the row; when the
  others get the lock, they re-check the `WHERE` against the new row version, match 0 rows, and
  get `409`.
- `UNIQUE (event_id, seat_id)` on `tickets` is the last line of defence. Even a bug in the
  application could not issue a second ticket for a seat.
- Redis is in the request path (rate limiter, event cache) but **never** decides who gets a seat.

## Where is the bottleneck?

The hold p95 grows with the burst size (1.2 s at 1,200 buyers, 3.4 s at 5,000), but correctness
does not change. To find out *why* it grows, the runner samples the API process during the
burst:

| | 1,200 buyers | 5,000 buyers |
|---|---:|---:|
| API event loop busy (peak 0.5 s window) | 100% | 100% |
| API process CPU (peak) | 1.20 cores | 1.36 cores |
| throughput | 735 req/s | 1,339 req/s |

I also changed the database pool. Hold p95 at 1,200 buyers:

| pg pool max | 10 | 20 | 50 |
|---|---:|---:|---:|
| hold p95 | 1.11 s | 1.20 s | 1.18 s |

- **The single Node.js process is saturated.** Its one JS thread never idles. A larger pool
  doesn't help, because the requests wait in Node, not in Postgres.
- The latency is **queueing**. All buyers arrive in the same millisecond, so the p95 is roughly
  the time one process needs to work through the whole burst (JWT verify, rate-limit script,
  user lookup, a 4-statement transaction, JSON, logging).
- **The next step is more API processes**: `node:cluster`, or several containers behind the
  proxy. This is safe because no state lives in process memory. Seats, holds and orders are in
  Postgres, and rate-limit windows are in Redis, so N processes give the same guarantees as one.

## Limits of this test

- k6 and the API run on the **same laptop** and compete for CPU (Intel i7-11800H, 16 threads).
  Absolute numbers are a lower bound, not a capacity plan.
- There is one hot event and one region. The network is loopback, so there is no real network
  latency.
- The payment provider is fake. Its 2 s delay is a constant, so "checkout → paid" measures the
  webhook path, not a real provider.
