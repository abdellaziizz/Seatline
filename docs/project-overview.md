# SeatLine: a ticketing system that can't sell the same seat twice

**Concert tickets go on sale. Thousands of people click "buy" in the same second, and many of
them want the same seats.** A naive system checks "is the seat free?" and then saves the
sale. Two requests can both pass that check before either one saves, and two people now own
one seat.

SeatLine is a ticketing backend (with a web app) built to get this right under load:

> **1,200 buyers press "hold" in the same instant for 100 seats: exactly 100 are sold, 0
> duplicate tickets.** At 5,000 buyers the result is the same, only slower.
> Measured with k6 against the real API, then checked in PostgreSQL
> ([load test report](loadtest.md)).

Node.js · Express 5 · PostgreSQL 18 · Redis 8 · Zod · Vitest + Testcontainers · k6 · React 19

---

## 1. The idea in one picture

A purchase is three steps, and each step has its own rule against double selling:

```
 pick seats ──► HOLD (5 min) ──► CHECKOUT (pay) ──► signed WEBHOOK ──► TICKETS
                   │                  │                    │
     one atomic UPDATE;     Idempotency-Key:       HMAC signature;
     the seat is yours or   a retry never makes    a duplicate or late
     you get 409            a second order         message changes nothing
```

1. **Hold.** The buyer picks up to 10 seats. The API reserves them for 5 minutes, or answers
   **409** and says exactly which seats were taken.
2. **Checkout.** The buyer pays. The API answers **202 Accepted**: the order is `pending`, and
   the payment result comes later.
3. **Webhook.** The payment provider calls back with a signed message. Only then does the order
   become `paid` and the QR tickets get issued. If the payment is declined, the seats go back on
   sale at once.

---

## 2. How each guarantee works

### Seats: one atomic conditional UPDATE

Taking a seat is a single statement:

```sql
UPDATE event_seats SET status = 'held', hold_id = $hold, held_until = $expiry, ...
WHERE event_id = $event AND seat_id = ANY($seats)
  AND (status = 'available' OR (status = 'held' AND held_until <= app_now()))
```

- Requests for the same seat queue on its row lock.
- The first one updates the row.
- The others re-check the `WHERE` against the new row, match 0 rows, and get 409.
- There is no "read, then write" gap to race through.
- As a last line of defence, `UNIQUE (event_id, seat_id)` on tickets means that even a bug in the
  code could not issue a second ticket for a seat.

### Expiry: lazy, not "wait for a cron job"

- Every query treats a hold whose time is over as **available**, through a database view and the
  database clock (`app_now()`). So a seat is free the moment its hold ends.
- A background sweeper later marks old rows as expired and fails orders that were never paid.
  It uses `FOR UPDATE SKIP LOCKED`, so it never blocks a buyer, and two sweepers never clean the
  same hold. Correctness never depends on it.

### Checkout: idempotent

- The client sends an `Idempotency-Key`. It is scoped to the user and stored with a hash of the
  request.
- **The same request again** (a double click or a network retry) returns the same order:
  `200` with `Idempotent-Replayed: true`.
- **The same key with a different body** is rejected with **422**.
- `UNIQUE(hold_id)` on orders means one hold can only ever have one order. That stays true even
  for two identical requests that arrive at the same moment, and a test covers that case.

### Payments: asynchronous, signed and replay-safe

- **Signature:** the provider signs each webhook with HMAC-SHA256 over its timestamp and the raw
  body. The signature is checked in constant time, and messages older than 5 minutes are
  refused.
- **Duplicates:** every provider event is stored once, so a repeated delivery changes nothing.
- **Allowed changes:** an order can only move from `pending` to `paid` or to `failed`.
- **Late payment:** if a "paid" message arrives after the payment window and someone else has
  already taken a seat, nothing is sold. The order becomes `failed` (`seats_lost`) and the
  payment is marked refunded.
- **Lock order:** every code path locks rows in the same order (hold, then order, then payment,
  then seats), so two paths can never deadlock each other.

The provider in this project is a fake one that behaves like a real one. It never asks for card
data.

### Redis: helps with speed, never decides who gets a seat

- **Cache-aside** for event lists and details:
  - a TTL plus random jitter, so cached pages don't all expire at once;
  - keys are deleted after every write, never updated;
  - a short Redis lock (released by a Lua compare-and-delete) so that only one request
    rebuilds a cold page.
- **Never cached:** seats, holds and orders. A stale "available" would sell a seat that is gone.
- **Rate limiting:** a sliding-window log in one atomic Lua script. The default is 10 hold or
  release requests per minute per user (or per IP for anonymous clients). Over the limit, the
  API answers **429** with `Retry-After`.
- **Fails open:** if Redis is down, the API skips the cache and the limiter and keeps selling
  tickets, served from Postgres. `/health` reports the outage (503).

### Accounts and organizers

- **Accounts:** JWT auth (HS256) and bcrypt password hashes. Login takes the same time whether
  the email exists or not.
- **Roles:** `customer` and `organiser`.
- **Creating events:** organizers describe sections (rows × seats per row, a price each). The
  API turns them into seats in one transaction. Limits: 1–20 sections, at most 5,000 seats.
- **Event lifecycle:** `draft`, then `published`, then `cancelled`. Seats and prices can't be
  changed after creation.
- **Dashboard:** live sold / held / available counts and revenue from paid orders.
- **Delete vs cancel:** an event that has orders can't be deleted (**422**), only cancelled, so
  buyers keep their order history.

### Errors, validation and operations

- **Validation:** Zod checks every input. Errors come back as one consistent JSON shape with a
  machine-readable `code`, such as `SEATS_UNAVAILABLE`, `HOLD_NOT_VALID` or
  `IDEMPOTENCY_KEY_REUSED`.
- **Database errors** map to meaningful answers. A Postgres deadlock or serialization failure
  becomes **503 `RETRY`**, never a raw 500.
- **Security:** `helmet`, a 100 KB body limit, and no stack traces in production.
- **Lifecycle:** graceful shutdown, and structured logs (pino).
- **Monitoring:** Prometheus metrics at `/metrics` (protected by a token when set). Requests
  are labelled by route **pattern**, never by id. A small public summary
  (`/api/system/summary`) feeds the live dashboard, and `/health` checks Postgres and Redis.

---

## 3. Architecture

```
            ┌──────────────┐
  Browser ─►│  React app   │  (Vite, TanStack Query, light/dark theme)
            └──────┬───────┘
                   │  same origin: /api/*, /health  (no CORS)
            ┌──────▼───────┐        ┌──────────────────────────────────────┐
            │  Express API │───────►│ PostgreSQL: seats, holds, orders,    │
            │  routes →    │        │ payments, tickets (source of truth)  │
            │  controllers │        └──────────────────────────────────────┘
            │  → services  │        ┌──────────────────────────────────────┐
            │  → repos     │───────►│ Redis: event cache, rate limits      │
            └──────▲───────┘        └──────────────────────────────────────┘
                   │ signed webhook
            ┌──────┴───────┐
            │ Payment      │  (fake provider for the demo)
            │ provider     │
            └──────────────┘
```

No state lives in the API process: seats, holds and orders are in Postgres, and rate-limit
windows are in Redis. Several API processes therefore give the same guarantees as one.

---

## 4. Proof

| What | Result |
|---|---|
| Load test, 1,200 buyers × 100 seats | **100 sold, 100 tickets, 0 duplicates**, hold p50 779 ms, p95 1,169 ms, 0 failed requests |
| Load test, 5,000 buyers × 100 seats | **100 sold, 0 duplicates**, hold p95 3,406 ms |
| Bot burst, 30 holds at once | 20 × `429` with `Retry-After` |
| Backend tests | 108 integration tests on **real** PostgreSQL and Redis (Testcontainers) |
| Web app tests | 128 unit and component tests (Vitest, Testing Library, MSW) |
| Seat-map query | 5.1 → 1.3 ms in the database after query-plan tuning ([explain.md](explain.md)) |

The tests cover the hard cases:
- parallel holds on the same seat;
- the same idempotency key sent twice at the same moment;
- duplicate, forged, old and late webhooks;
- the sweeper running twice in parallel;
- Redis really stopped;
- a check that removing the unique-ticket constraint would allow a double sale.

**Where the limit is:** during the burst the single Node.js process is 100% busy, and a bigger
database pool doesn't change the latency. The next step is more API processes, which is safe
because none of them keeps state.

---

## 5. The web app

A React front end that uses only the real API:
- event list and details;
- a seat map that handles up to 5,000 seats (keyboard navigable, status never shown by color
  alone);
- a hold countdown and test-payment checkout;
- one QR code per ticket;
- "My orders" with a timeline;
- the organizer dashboard, and event creation with a live seat-map preview;
- a live system dashboard and an animated replay of the recorded load test.

It has light and dark themes and works at 375 px.

---

## 6. What is documented

- [`docs/decisions.md`](decisions.md): 47 numbered design decisions, each with its reasoning
  (e.g. why expiry is lazy, why Redis fails open, why the webhook rebuilds everything from the
  database).
- [`docs/loadtest.md`](loadtest.md): the flash-sale test, its invariants and the bottleneck
  analysis.
- [`docs/postman/`](postman/): a 29-request Postman collection with tests for every request.
- [`README.md`](../README.md): how to run it.

---

## 7. What's next

- Run several API processes (cluster or containers) to raise throughput.
- Deploy behind a reverse proxy (bind address, `trust proxy`, demo payment-provider setting).
- Replace the fake provider with a real one. The webhook path is already built for real
  providers: signatures, retries, duplicates and late events.
