# Testing the API with Postman

The collection [SeatLine.postman_collection.json](SeatLine.postman_collection.json) has 29
requests, each with a test. It saves tokens, seat ids, hold ids and order ids into variables by
itself, so you only press **Send** (or **Run**).

## 1. Start the API

```bash
docker compose up -d        # Postgres + Redis
npm run db:migrate          # applies 0001 + 0002
npm run db:seed             # demo event 22222222-2222-4222-8222-222222222222 (500 seats)
npm run dev                 # API on http://localhost:3000
curl http://localhost:3000/health   # {"status":"success","services":{"postgres":"ok","redis":"ok"}}
```

Check these values in `.env`:
- `NODE_ENV=development`: the fake payment provider only sends its webhook in development, so
  orders stay `pending` without it.
- `REDIS_HOST=localhost`, because the API runs outside Docker.
- `APP_URL` is unset or `http://127.0.0.1:3000`. The webhook is sent there, so it must match
  `PORT`.

## 2. Import

Postman → **Import** → choose `docs/postman/SeatLine.postman_collection.json`.
Open the collection → **Variables** and check that `baseUrl` is `http://localhost:3000`.

| variable | meaning |
|---|---|
| `baseUrl` | API address |
| `eventId` | the seeded demo event (change it to test another event) |
| `password` | password used for the accounts the collection registers |
| `organiserEmail` | the account used by folder 6 (see step 4) |
| everything else | filled in automatically by the test scripts |

## 3. Run the buyer flow (folders 0–5)

Right-click the collection → **Run collection** → untick folder 6 → **Run**.
Or open the requests one by one, in order:

| # | request | expected |
|---|---|---|
| 0 | `GET /health`, `GET /api/system/summary`, `GET /metrics` | 200, safe totals (`Cache-Control: no-store`), Prometheus text |
| 1 | Register buyer → Login buyer → Me | 201 → 200, token saved → 200 with `display_name` |
| 2 | List events (send twice) | 200, `X-Cache: MISS` then `HIT` |
| 2 | Seat map | 200, two free seats saved |
| 3 | Hold seat | **201**, `holdId` saved, `RateLimit-*` headers |
| 3 | Hold the same seat again | **409 `SEATS_UNAVAILABLE`** |
| 3 | Checkout (`Idempotency-Key`) | **202 `pending`** |
| 3 | Checkout replay, same key | **200**, `Idempotent-Replayed: true`, same order id |
| 3 | Get order (wait ~2 s) | `paid`: the signed webhook arrived |
| 3 | My orders | the new order first, with event name and seat positions |
| 4 | Hold another seat → Release hold | 201 → 200, seat released |
| 5 | No token / no key / bad body / customer creates event | 401 / 400 / 400 / 403 |

The register request makes a new email every time, so you can run the collection as often as you
like.

## 4. Organiser flow (folder 6)

A new account is always a `customer`. To make an organiser:

1. Open **Register buyer** and change its body's email to `organiser@example.com` (the value of
   `organiserEmail`). Send it once, then change the email back to `{{buyerEmail}}`.
2. Make that account an organiser in the database (use your `DB_USER` / `DB_NAME` from `.env`):
   ```bash
   docker exec -it seatline_postgres psql -U <DB_USER> -d <DB_NAME> \
     -c "UPDATE users SET role = 'organiser' WHERE email = 'organiser@example.com';"
   ```
3. Run folder 6: login → create event (`draft`) → My events / My event (live counts, sections)
   → the public gets 404 → publish → the public gets 200.

`DELETE /api/events/:id` returns 204 for an event without orders. If the event has orders it
returns **422 `BAD_REFERENCE`**, and the event and its orders stay. Cancel it instead
(`PATCH` with `{ "status": "cancelled" }`).

## 5. See the rate limiter (429)

Run only **5. Errors → Invalid body -> 400** in the Collection Runner with **12 iterations**.
The limiter runs before validation, so after 10 requests in a minute you get **429** with a
`Retry-After` header. The test on those last runs fails on purpose: it expects 400.
These requests never take a seat. The budget is 10 per minute **per user**, shared by "hold" and
"release". After a full collection run, wait a minute.

## Notes

- In `development` error responses include a `stack` field, and it shows file paths on your
  machine. Keep that in mind when you record your screen. In `production` it is never sent.
- `paymentMethod: "fake_declined"` makes the provider report a failed payment: the order becomes
  `failed` and the seats are freed.
- Run it from the command line (no Postman app needed):
  `npx newman run docs/postman/SeatLine.postman_collection.json`
