# SeatLine

Concurrency-safe ticketing API: browse events, hold seats for five minutes, pay, receive tickets.
Express 5 · PostgreSQL 18 · Redis 8 · Zod · Vitest + Testcontainers.

## Run

```bash
docker compose up -d          # postgres + redis
cp .env.example .env          # fill in the values (REDIS_HOST=localhost outside Docker)
npm run db:migrate
npm run dev
npm run test:run              # needs Docker (Testcontainers)
```

## What Redis does and does not do

| Redis DOES | Redis does NOT |
|---|---|
| Cache the event list and event details (cache-aside, TTL + jitter) | Store or guard seat state: Postgres does (atomic conditional `UPDATE` + `UNIQUE(event_id, seat_id)`) |
| Get invalidated by **deleting** keys after every event write (list via a version counter) | Hold anything that cannot be rebuilt from Postgres |
| Protect against cache stampedes with a short `SET NX PX` lock + Lua compare-and-delete | Act as a lock for anything where two holders would be a bug (no fencing tokens) |
| Fail open: if Redis is down the API still works, served from Postgres | Make the API slower when it is down (fails fast: no offline queue, 500 ms timeout) |

Every cached response carries `X-Cache: HIT | MISS`.

Design decisions with the reasoning behind them: [docs/decisions.md](docs/decisions.md).
