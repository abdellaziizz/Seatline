# Seat-map query: EXPLAIN before / after (Day 11)

The hottest read in a flash sale is the seat map, `GET /api/events/:id/seats`:

```sql
SELECT seat_id, section, row, number, price_minor, status
FROM event_seats_effective          -- view: expired holds read as 'available'
WHERE event_id = $1
ORDER BY section, row, number;
```

Reproduce everything below with `npm run bench:explain` (needs Docker). It runs
[backend/bench/explainSeatMap.js](../backend/bench/explainSeatMap.js) against a throwaway
Testcontainers database and prints this report's numbers as markdown.

## Setup

- PostgreSQL 18 (Testcontainers), the real migrations, then `VACUUM ANALYZE` after loading.
- 20 published events × 5,000 seats = 100,000 rows in `event_seats`
  (10 sections × 10 rows × 50 seats per event).
- Target event: 20% sold, 10% (500 seats) held by 50 holds of 10 seats, half of them expired
  (the view shows those seats as available).
- Timings: `EXPLAIN (ANALYZE, BUFFERS)` for the plan, plus the median of 30 runs measured from
  Node (the round trip includes sending 5,000 rows to the client).

## BEFORE: `random_page_cost = 4` (the default)

```
Sort (actual time=4.737..4.917 rows=5000.00 loops=1)
  Sort Key: s.section, s."row", s.number
  Sort Method: quicksort  Memory: 388kB
  Buffers: shared hit=149
  ->  Bitmap Heap Scan on event_seats s (actual time=0.121..0.681 rows=5000.00 loops=1)
        Recheck Cond: (event_id = '...'::uuid)
        Heap Blocks: exact=111
        Buffers: shared hit=149
        ->  Bitmap Index Scan on event_seats_pkey (actual time=0.108..0.109 rows=5000.00 loops=1)
              Index Cond: (event_id = '...'::uuid)
              Buffers: shared hit=38
Planning Time: 0.070 ms
Execution Time: 5.097 ms
```

Median round trip: **11.60 ms**.

The planner finds the rows through the primary key `(event_id, seat_id)` and then **sorts** them.
We already have an index in exactly the requested order, `event_seats_position_key`
`UNIQUE (event_id, section, row, number)`, but the planner never used it. Fetching the rows in
index order costs about 5,000 random heap page reads, and the default `random_page_cost = 4`
prices each random read at 4× a sequential one. That made the sorted bitmap scan look cheaper.

The fetch takes under 1 ms. About 4 of the 5.1 ms go to the sort. `section` and `row` are `text`,
and the database collation is `en_US.utf8`, so every comparison is a locale-aware `strcoll`.
That is far more expensive than the planner's cost model assumes.

## AFTER: migration 0002 sets `random_page_cost = 1.1`

```
Index Scan using event_seats_position_key on event_seats s (actual time=0.018..1.203 rows=5000.00 loops=1)
  Index Cond: (event_id = '...'::uuid)
  Buffers: shared hit=5043
Planning Time: 0.056 ms
Execution Time: 1.319 ms
```

Median round trip: **6.95 ms**.

| | plan | execution | round trip (median) |
|---|---|---:|---:|
| before | Bitmap Heap Scan (pkey) + Sort | 5.10 ms | 11.60 ms |
| after | Index Scan on `position_key`, no Sort | 1.32 ms | 6.95 ms |

That is about **3–4× faster in the database and ~1.7× faster end to end**, with no change to the
query. The round trip shrinks less because most of the remaining time goes to sending 5,000 rows
to Node. Timings vary by ±10% between runs; the plan shapes don't change.

Why 1.1: on SSDs (and with the data in RAM, as here) a random page read costs almost the same as a
sequential one. The default of 4 dates from spinning disks. 1.1 is the common setting for SSDs and
cloud volumes.

"More buffers" (5,043 vs 149) is expected and fine. The index scan visits a heap page once per row
instead of once per page, but all of those are shared-buffer **hits** (memory, no disk).

### Alternatives measured (and not taken)

| variant | execution |
|---|---:|
| text `ORDER BY`, planner's default choice (before) | ~5.4 ms |
| same query, index scan forced (`enable_bitmapscan/seqscan = off`) | ~1.3–1.5 ms |
| `ORDER BY section COLLATE "C", row COLLATE "C", number` | ~4.9 ms (still sorts: no index in "C" order) |
| `ORDER BY seat_id` (sorted) | ~2.2 ms |
| `ORDER BY seat_id` via pkey index scan | ~1.2 ms |
| **`random_page_cost = 1.1`, original query (chosen)** | **~1.4–2.0 ms** |

- Forcing plans with `enable_*` settings is a debugging tool, not a fix. It affects every query on
  the connection.
- `COLLATE "C"` alone doesn't help. The index is still in `en_US` order, so Postgres still sorts.
- `ORDER BY seat_id` is fast, but it changes the API's ordering contract (seats come back in
  section/row/number order). The cost setting gets the same speed without changing the query.

## Indexes on `event_seats`: which ones are actually used?

The bench resets the statistics (`pg_stat_reset()`), then runs a realistic workload through the
real repository functions: 200 × (hold 2 seats → checkout read → webhook lock → release), plus
20 seat-map reads. This is the result from `pg_stat_user_indexes`:

| index | idx_scan | size |
|---|---:|---:|
| `event_seats_held_until_idx` | 600 | 16 kB |
| `event_seats_hold_id_idx` | 400 | 32 kB |
| `event_seats_pkey` | 202 | 4936 kB |
| `event_seats_position_key` | 20 | 6504 kB |

`event_seats_held_until_idx (held_until) WHERE status = 'held'` was meant for an expiry sweeper
that scans seats. But the real sweeper scans **holds**, through `holds_active_expires_idx`, and
frees seats by `hold_id`. Still, it has 600 scans. Which query uses it?

The "seats of this hold" lookups do (checkout, webhook, release: `hold_id = $1 AND status =
'held'`). Their `status = 'held'` matches the partial index's predicate, so the planner combines
it with the exact `hold_id` index:

```
LockRows (actual time=0.059..0.062 rows=10.00 loops=1)
  ->  Sort (actual time=0.058..0.059 rows=10.00 loops=1)
        Sort Key: seat_id
        ->  Bitmap Heap Scan on event_seats (actual time=0.050..0.053 rows=10.00 loops=1)
              Recheck Cond: ((hold_id = '...'::uuid) AND (status = 'held'::seat_status))
              ->  BitmapAnd (actual time=0.047..0.047 rows=0.00 loops=1)
                    ->  Bitmap Index Scan on event_seats_hold_id_idx (actual time=0.002..0.002 rows=10.00 loops=1)
                          Index Cond: (hold_id = '...'::uuid)
                    ->  Bitmap Index Scan on event_seats_held_until_idx (actual time=0.044..0.044 rows=2889.00 loops=1)
Execution Time: 0.088 ms
```

`hold_id_idx` already finds the exact 10 rows in 0.002 ms. The planner then reads **2,889**
entries of the partial index (every held seat in the table, plus dead entries from earlier
updates) just to AND them away. After the index is dropped:

```
LockRows (actual time=0.016..0.018 rows=10.00 loops=1)
  ->  Sort (actual time=0.015..0.015 rows=10.00 loops=1)
        Sort Key: seat_id
        ->  Index Scan using event_seats_hold_id_idx on event_seats (actual time=0.010..0.013 rows=10.00 loops=1)
              Index Cond: (hold_id = '...'::uuid)
              Filter: (status = 'held'::seat_status)
Execution Time: 0.026 ms
```

| | with `held_until_idx` | without (0002) |
|---|---:|---:|
| hold lookup, execution | 0.088 ms | 0.026 ms |
| hold lookup, median round trip (200 runs) | 0.164 ms | 0.103 ms |
| hold + release cycle, 2 seats (median of 1,000) | 0.617 ms | 0.553 ms |

The index made the reads slower, and it was one more index to update on every hold and release
(about 10% of the write cost). In a flash sale the gap only grows: the partial index holds every
held seat of **every** event, while `hold_id_idx` always returns just the seats of one hold.
Migration 0002 drops it.

**Lesson:** "the index has scans" does not mean "the index helps". Compare the plans with and
without it. A first version of this bench reported 0 scans, but only because a data-loading bug
held every free seat, which made the partial index too big for the planner to choose. The
corrected data showed the real picture.

### Finding: seat updates are never HOT

Of the 800 row updates on `event_seats`, **0 were HOT** (heap-only tuple) updates. An update can
only be HOT when **no indexed column changes**. A hold changes `status`, `hold_id` and
`held_until`, and `hold_id` is indexed (`event_seats_hold_id_idx`, which the release, checkout and
webhook paths need). Before 0002, `held_until` and `status` (partial-index predicate) were
indexed too.

So the comment in `0001_init.up.sql` ("fillfactor = 85 … so status flips can be HOT updates") is
wrong for this schema. 0001 is already applied, so it is not edited. The free space per page is
harmless, and it would start to pay off if `hold_id` ever stopped being indexed.

## Operating note

`ALTER DATABASE … SET random_page_cost` applies to **new** connections. After running
`npm run db:migrate`, restart the API so its pool picks the setting up. Check it with
`SHOW random_page_cost;` (it should print `1.1`). The migration needs the database owner, which is
the app user in docker compose and in Testcontainers.
