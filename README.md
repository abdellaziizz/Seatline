# SeatLine

Concurrency-safe ticketing API: browse events, hold seats for five minutes, pay, receive tickets.
Express 5 · PostgreSQL 18 · Redis 8 · Zod · Vitest + Testcontainers · k6.

> **1,200 buyers hit "hold" in the same instant for 100 seats → exactly 100 sold, 0 duplicate
> tickets** (hold p95 1.2 s). At 5,000 buyers: still exactly 100 sold.
> [Load test results](docs/loadtest.md) · `npm run load:test`

## Run

```bash
docker compose up -d          # postgres + redis
cp .env.example .env          # fill in the values (REDIS_HOST=localhost outside Docker)
npm run db:migrate
npm run db:seed               # demo event with 500 seats
npm run dev                   # API with auto-restart (nodemon); npm start in production
npm run test:run              # needs Docker (Testcontainers)
npm run load:test             # k6 flash sale vs the real API (needs Docker + k6)
```

Manual API testing: import the Postman collection, see [docs/postman/README.md](docs/postman/README.md).

## What Redis does and does not do

| Redis DOES | Redis does NOT |
|---|---|
| Cache the event list and event details (cache-aside, TTL + jitter) | Store or guard seat state: Postgres does (atomic conditional `UPDATE` + `UNIQUE(event_id, seat_id)`) |
| Get invalidated by **deleting** keys after every event write (list via a version counter) | Hold anything that cannot be rebuilt from Postgres |
| Protect against cache stampedes with a short `SET NX PX` lock + Lua compare-and-delete | Act as a lock for anything where two holders would be a bug (no fencing tokens) |
| Rate-limit `/holds` with an atomic Lua sliding window (429 + `Retry-After`) | Decide whether a seat can be sold: the limiter only slows floods down |
| Fail open: if Redis is down the API still works, served from Postgres | Make the API slower when it is down (fails fast: no offline queue, 500 ms timeout) |

Every cached response carries `X-Cache: HIT | MISS`. Rate-limited responses carry `RateLimit-Limit`, `RateLimit-Remaining` and, on 429, `Retry-After`.

## Observability and performance

- `GET /metrics`: Prometheus metrics (request latency histogram by route pattern, holds succeeded /
  conflicted, sweeper releases, rate-limit rejections, cache hit / miss, process stats). Set
  `METRICS_TOKEN` to require `Authorization: Bearer <token>`.
- `GET /api/system/summary`: a few safe totals for the public system dashboard (requests, p95,
  5xx rate, cache hit rate, holds, rate-limited, active holds). Public and never cached; it never
  exposes `/metrics` or its token. See decision 46.
- Seat-map query plan before / after tuning: [docs/explain.md](docs/explain.md). Reproduce it with
  `npm run bench:explain` (needs Docker).

Design decisions with the reasoning behind them: [docs/decisions.md](docs/decisions.md).
