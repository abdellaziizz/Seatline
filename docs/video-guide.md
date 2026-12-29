# Recording the SeatLine demo video

How to set up, and what to show scene by scene, so the video covers every backend feature.
Every terminal command here was run against a copy of the project before this guide was
written.

---

## 1. What you need

| Tool | Used for | Check |
|---|---|---|
| Docker | Postgres + Redis (`docker compose`), Testcontainers, load test | `docker ps` |
| Node.js 24 | API and web app | `node -v` |
| k6 | the flash-sale load test | `k6 version` |
| `curl`, `jq`, `uuidgen` | terminal scenes | `jq --version` |
| Postman (optional) | the collection in `docs/postman/` | |
| A browser with a private window | two buyers at once (race scene) | |
| A screen recorder | OBS Studio, or the GNOME screenshot tool (Print Screen, then switch to video) | |

---

## 2. Get ready (before you press record)

### 2.1 Start everything

```bash
cd ~/path/to/SeatLine/Project
docker compose up -d                 # seatline_postgres + seatline-redis
npm run db:migrate
npm run db:seed                      # "SeatLine Demo Concert", 500 seats
npm run dev                          # API on http://127.0.0.1:3000   (terminal 1)

cd frontend && npm run dev           # web app on http://localhost:5173 (terminal 2)
```

`.env` must have `NODE_ENV=development`. Only then does the fake payment provider send its
webhooks, which is what turns orders into `paid`.

### 2.2 Accounts

Make three accounts in the web app (**Create account**):

| Who | Example email | Where |
|---|---|---|
| Buyer A | `buyer.a@example.com` | normal window |
| Buyer B | `buyer.b@example.com` | private window |
| Organizer | `organizer@example.com` | sign in when you need it |

Make the organizer an organizer. This loads `.env` into the shell and prints nothing:

```bash
set -a; . ./.env; set +a
docker exec -it seatline_postgres psql -U "$DB_USER" -d "$DB_NAME" \
  -c "UPDATE users SET role='organiser' WHERE email='organizer@example.com';"
```

Then refresh the browser. An **Organizer** link appears in the header.

### 2.3 A terminal for the API scenes (terminal 3)

```bash
export API=http://127.0.0.1:3000
export EVENT=22222222-2222-4222-8222-222222222222   # the seeded event
export J='Content-Type: application/json'
set -a; . ./.env; set +a                              # for psql later; prints nothing
```

### 2.4 Make the screen clean

- **Never show `.env`.** It has your database password and JWT secret.
- In development an error response includes `stack`, which shows file paths on your machine.
  Every command below leaves it out: they keep only the fields they need, or use
  `jq 'del(.stack)'`.
- Don't print tokens. The commands keep them in variables.
- Browser zoom 110–125 %, hide the bookmarks bar, close other tabs, turn off notifications.
- Terminal font about 16–18 pt.
- Record in short clips, one per scene below, then join them. A mistake then costs one clip,
  not the whole video.

---

## 3. The feature list (what the video should prove)

| # | Backend feature | Scene |
|---|---|---|
| 1 | Atomic seat holds: one conditional `UPDATE`, so a seat can never be held twice | A, B |
| 2 | 409 with the exact taken seats (`unavailableSeatIds`) | B, D |
| 3 | Hold timer (5 min) and **lazy expiry**: an expired hold is free at once, the sweeper only cleans up | E |
| 4 | Idempotent checkout: same key gives the same order, same key with another body gives 422 | D |
| 5 | Asynchronous payment: 202 `pending`, then an HMAC-signed webhook | A, F |
| 6 | Webhook security: signature, 5-minute replay window, duplicates ignored | F, L |
| 7 | Declined payment: order `failed`, seats released at once | C |
| 8 | Redis cache-aside (`X-Cache: MISS/HIT`), never for seat state | G |
| 9 | Fail open: Redis down, the API still sells seats; `/health` says 503 | G |
| 10 | Redis Lua sliding-window rate limiter: 429 + `Retry-After` | H |
| 11 | JWT auth, bcrypt, roles (customer / organiser) | A, I |
| 12 | Organizer API: sections become seats, draft → published → cancelled, live counts and revenue | I |
| 13 | Data safety: delete an event with orders gives 422, cancel instead | I |
| 14 | Observability: Prometheus `/metrics`, `/api/system/summary`, `/health`, structured logs | J |
| 15 | Load test: 1,200 buyers, 100 seats, exactly 100 sold, 0 duplicates | K |
| 16 | 108 integration tests on real Postgres + Redis (Testcontainers) | L |

---

## 4. Scenes

Each scene says what to do, then what to say (or write as a caption).

### Scene 0: the hook (10 s)

1. Open `http://localhost:5173/system/demo` and click **Replay**.
2. **Say:** "1,200 people try to buy 100 seats in the same instant. Exactly 100 are sold, zero
   double bookings. This is a recorded load test of my API; let me show you how it works."

### Scene A: buying a ticket (40 s)

1. Buyer A window: **Events**, then the seeded event, then **Choose seats**.
2. Pick 2 seats. The sidebar shows the seats and the total.
3. Click **Hold seats**. The checkout page shows the hold countdown.
4. Choose **Test payment: succeeds**, then **Pay now**.
5. The processing page waits, then shows **Your seats are confirmed** with one QR code per
   seat.
6. **Say:** "The hold is an atomic update in PostgreSQL. Checkout answers 202 pending; the
   payment provider confirms later with a signed webhook, and only then are tickets issued."

### Scene B: two buyers, one seat (30 s)

1. Put the two windows side by side. Both open the same seat map and select the **same** seat.
2. Click **Hold seats** in window A, then in window B.
3. A goes to checkout. B sees **"<seat> was just taken by someone else. Please choose another."**,
   and only that seat is removed from B's selection.
4. **Say:** "Both clicked; the database decides. The second request matches zero rows and gets
   409 with the exact seat, so the page can say which one."

### Scene C: declined payment (20 s)

1. Buyer B holds a free seat and pays with **Test payment: declined**.
2. The page says **"Payment declined, your seats were released"**. Open the seat map: the seat
   is available again.
3. **Say:** "A declined payment is a real outcome, not an error: the order is stored as failed
   and the seats go back on sale immediately."

### Scene D: idempotency in the terminal (40 s)

```bash
TOKEN=$(curl -s -X POST $API/api/auth/register -H "$J" \
  -d "{\"email\":\"demo$(date +%s)@example.com\",\"name\":\"Demo Buyer\",\"password\":\"Passw0rd!x\",\"confirmPassword\":\"Passw0rd!x\"}" | jq -r .token)

SEATS=$(curl -s $API/api/events/$EVENT/seats | jq -c '[.data.seats[] | select(.status=="available") | .seat_id][0:2]')
HOLD=$(curl -s -X POST $API/api/events/$EVENT/holds -H "$J" -H "Authorization: Bearer $TOKEN" \
  -d "{\"seatIds\":$SEATS}" | jq -r .data.holdId); echo "hold $HOLD for seats $SEATS"

# the same seat again -> 409 with the exact seat id
curl -s -X POST $API/api/events/$EVENT/holds -H "$J" -H "Authorization: Bearer $TOKEN" \
  -d "{\"seatIds\":[$(echo $SEATS | jq '.[1]')]}" | jq '{code, details}'

KEY=$(uuidgen)
# 1) first checkout -> 202 (pending)
curl -s -o /dev/null -w "first:  %{http_code}\n" -X POST $API/api/orders -H "$J" \
  -H "Authorization: Bearer $TOKEN" -H "Idempotency-Key: $KEY" \
  -d "{\"holdId\":\"$HOLD\",\"paymentMethod\":\"fake_ok\"}"
# 2) the same request again (a retry / double click) -> 200 + Idempotent-Replayed: true
curl -s -D - -o /dev/null -X POST $API/api/orders -H "$J" \
  -H "Authorization: Bearer $TOKEN" -H "Idempotency-Key: $KEY" \
  -d "{\"holdId\":\"$HOLD\",\"paymentMethod\":\"fake_ok\"}" | grep -iE '^HTTP|^idempotent'
# 3) same key, different body -> 422
curl -s -X POST $API/api/orders -H "$J" -H "Authorization: Bearer $TOKEN" \
  -H "Idempotency-Key: $KEY" -d "{\"holdId\":\"$HOLD\",\"paymentMethod\":\"fake_declined\"}" | jq '{code, message}'
```

You should see `202`, then `HTTP/1.1 200 OK` with `Idempotent-Replayed: true`, then
`IDEMPOTENCY_KEY_REUSED`. Wait about 3 seconds, then:

```bash
ORDER=$(curl -s $API/api/orders -H "Authorization: Bearer $TOKEN" | jq -r '.data.orders[0].id')
curl -s $API/api/orders/$ORDER -H "Authorization: Bearer $TOKEN" \
  | jq '.data.order | {status, total_minor, currency, tickets: [.tickets[] | {section, row, number}]}'
```

**Say:** "Network retries can never charge twice: the key is stored with a hash of the request.
The webhook arrived by itself and the order is paid."

### Scene E: hold expiry is lazy (40 s)

A hold lasts 5 minutes. Instead of waiting, move one hold into the past:

```bash
SEAT=$(curl -s $API/api/events/$EVENT/seats | jq '[.data.seats[] | select(.status=="available") | .seat_id][0]')
HOLD=$(curl -s -X POST $API/api/events/$EVENT/holds -H "$J" -H "Authorization: Bearer $TOKEN" \
  -d "{\"seatIds\":[$SEAT]}" | jq -r .data.holdId)
curl -s $API/api/events/$EVENT/seats | jq ".data.seats[] | select(.seat_id==$SEAT) | .status"   # "held"

docker exec seatline_postgres psql -U "$DB_USER" -d "$DB_NAME" -c \
  "UPDATE holds SET expires_at = now() - interval '1 minute' WHERE id = '$HOLD';
   UPDATE event_seats SET held_until = now() - interval '1 minute' WHERE hold_id = '$HOLD';"

curl -s $API/api/events/$EVENT/seats | jq ".data.seats[] | select(.seat_id==$SEAT) | .status"   # "available"
docker exec seatline_postgres psql -U "$DB_USER" -d "$DB_NAME" -Atc \
  "SELECT status FROM event_seats WHERE event_id = '$EVENT' AND seat_id = $SEAT;"            # still "held"
```

Within 30 seconds (the sweeper interval) the row becomes `available`. Run the last command again
to show it. With `LOG_LEVEL=info`, the API terminal also logs `hold sweeper: expired holds`.

**Say:** "The API already sells the seat, although the row still says held. Every query treats
an expired hold as free, on the database clock. The background sweeper only tidies up, so
correctness never depends on it."

**If your rate-limit budget is used up** (scenes D–E make several hold requests), wait one
minute before scene H.

### Scene F: webhook security (20 s)

```bash
# wrong signature -> 401 SIGNATURE_INVALID
curl -s -X POST $API/api/webhooks/fakepay -H "$J" \
  -H "Fakepay-Signature: t=$(date +%s),v1=deadbeef" -d '{"id":"evt_fake"}' | jq '{code, message}'
# old timestamp (replay attack) -> 401 SIGNATURE_EXPIRED
curl -s -X POST $API/api/webhooks/fakepay -H "$J" \
  -H "Fakepay-Signature: t=1700000000,v1=deadbeef" -d '{"id":"evt_fake"}' | jq '{code, message}'
```

**Say:** "Webhooks are HMAC-SHA256 over the timestamp and the raw body, compared in constant
time, and refused when older than 5 minutes. Duplicate deliveries are ignored, and a late
payment for seats someone else bought is refunded. The tests in scene L prove those cases."

### Scene G: Redis cache, and Redis going down (40 s)

```bash
curl -si $API/api/events | grep -i '^x-cache'    # X-Cache: MISS
curl -si $API/api/events | grep -i '^x-cache'    # X-Cache: HIT
```

Open `http://localhost:5173/system` in the browser, then stop Redis:

```bash
docker stop seatline-redis
curl -s -o /dev/null -w "health: %{http_code}\n" $API/health      # 503
curl -s $API/health | jq -c .services                              # redis: unreachable
curl -s -o /dev/null -w "events: %{http_code}\n" $API/api/events   # still 200
```

In the browser, the Redis card turns **Unreachable**. Buy a seat in the web app: it still works.

```bash
docker start seatline-redis
```

**Say:** "Redis caches event pages, never seat state; Postgres is the only source of truth. If
Redis dies, the API fails open: slower, but people can still buy tickets."

### Scene H: rate limiting (20 s)

```bash
for i in $(seq 1 12); do
  curl -s -o /dev/null -w "request $i: %{http_code}  Retry-After: %header{retry-after}\n" \
    -X POST $API/api/events/$EVENT/holds -H "$J" -H "Authorization: Bearer $TOKEN" -d '{}'
done
```

The first requests answer `400` (empty body), then `429` with a `Retry-After` in seconds. The
limit is 10 hold or release requests per minute per user, so if you just held seats the 429s
start earlier.

**Say:** "An atomic Lua script in Redis keeps a sliding window per user. Bots get 429 with a
retry time; the web app turns that into a live countdown."

### Scene I: the organizer side (50 s)

1. Sign in as the organizer, then **Organizer**, then **Create event**.
2. Add 2–3 sections (rows, seats per row, price). The **live seat map preview** updates as you
   type. Try 100 rows × 60 seats: "6,000 seats is over the limit of 5,000". Set it back.
3. **Create draft**. The event is not on the public list yet. Click **Publish**.
4. As Buyer A, buy 2 seats of the new event and hold 1 more.
5. Back on the dashboard: **sold / held / available** and **revenue** update.
6. Click **Delete** on that event. You get "This event can't be deleted", because it has orders
   (422), and the option to **Cancel event** instead.
7. **Say:** "Organizers send sections; the API turns them into seats in one transaction.
   Counts are live from the database, and an event with orders can never be deleted, only
   cancelled."

### Scene J: observability (20 s)

1. `http://localhost:5173/system`: live requests, p95 latency, 5xx rate, cache hit rate, active
   holds, and the charts built from the page's own samples.
2. In the terminal:

```bash
curl -s $API/metrics | grep -E '^seatline_(holds_total|rate_limited_total|cache_requests_total)'
```

3. **Say:** "Prometheus metrics labelled by route pattern, never by id, plus a small public
   summary for the dashboard that never exposes /metrics itself."

### Scene K: the load test (record it separately; speed it up in editing)

```bash
npm run load:test -- --live          # k6 dashboard at http://127.0.0.1:5665 while it runs
```

It starts its own throwaway Postgres and Redis, never your dev database. At the end it prints
what **Postgres** says was sold: 100 seats, 100 tickets, 0 duplicates.

**Say:** "1,200 buyers in the same millisecond; the database, not the client, is the judge."

### Scene L: the tests (speed it up)

```bash
npm run test:run                     # 108 tests, real Postgres + Redis in containers
npx vitest run backend/tests/integration/webhooks.test.js     # signatures, duplicates, late payment
npx vitest run backend/tests/integration/constraints.test.js  # UNIQUE(event_id, seat_id) on tickets
```

**Say:** "Every guarantee has a test against a real database: parallel holds, the same key twice
at once, duplicate and late webhooks, the sweeper, Redis down."

### Scene M: close (10 s)

1. Open `http://localhost:5173/system/how-it-works`.
2. Toggle dark mode once.
3. **Say:** "Express, PostgreSQL, Redis, React. Code and design decisions are on GitHub."

---

## 5. Suggested cuts

- **Short (about 2 minutes):** 0 → A → B → D → G → K → M.
- **Full (6–8 minutes):** every scene in order.

## 6. Ready-to-edit post text

> I built SeatLine, a ticketing API that can't sell the same seat twice.
>
> 1,200 buyers hit "hold" on 100 seats in the same instant: exactly 100 sold, 0 duplicates.
>
> What's inside:
> - atomic seat holds in PostgreSQL (one conditional UPDATE), with lazy expiry
> - idempotent checkout (Idempotency-Key + request hash)
> - async payments with HMAC-signed, replay-protected webhooks
> - a Redis cache that fails open, and a Lua sliding-window rate limiter
> - Prometheus metrics, a k6 load test, and 108 integration tests on real Postgres + Redis
>
> Node.js · Express 5 · PostgreSQL 18 · Redis 8 · React
> [GitHub link]
