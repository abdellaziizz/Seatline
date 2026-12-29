// Reproducible query-plan benchmark for the seat map (Day 11).
//   npm run bench:explain            (needs Docker; uses a throwaway Postgres)
//
// 1. Start Postgres 18 (Testcontainers), run the REAL migrations.
// 2. Load realistic data: 20 events x 5,000 seats, some sold, some held
//    (half of those holds already expired).
// 3. EXPLAIN (ANALYZE, BUFFERS) the seat-map query BEFORE migration 0002
//    (random_page_cost = 4, the default) and AFTER (1.1, set by 0002).
// 4. Recreate the index 0002 dropped, run a representative workload through
//    the REAL repository functions and report which event_seats indexes are
//    actually used (pg_stat_user_indexes) and how many updates were HOT.
// 5. Measure the write cost of hold/release cycles with and without that
//    index.
// Output: markdown on stdout (copied into docs/explain.md).

// Same safe env as the tests: config.js validates it at import time.
Object.assign(process.env, {
  NODE_ENV: "test",
  PORT: "3999",
  JWT_SECRET: "bench-secret-bench-secret-bench-secret-0000",
  WEBHOOK_SECRET: "b".repeat(64),
  DB_HOST: "db-not-injected.invalid",
  DB_PORT: "5432",
  DB_USER: "x",
  DB_PASSWORD: "x",
  DB_NAME: "x",
  REDIS_HOST: "redis-not-injected.invalid",
  REDIS_PORT: "6379",
});

const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
const pg = (await import("pg")).default;
const { setPool } = await import("../src/config/db.js");
const { migrateUp } = await import("../src/scripts/migrate.js");
const holdRepo = await import("../src/repositories/holdRepository.js");
const orderRepo = await import("../src/repositories/orderRepository.js");
const findSeatsByEventId = (
  await import("../src/repositories/seatRepository.js")
).default;

const EVENTS = 20;
const SEATS_PER_EVENT = 5000; // the schema's MAX_SEATS_PER_EVENT
const SEAT_MAP_SQL = `SELECT seat_id, section, row, number, price_minor, status
FROM event_seats_effective
WHERE event_id = $1
ORDER BY section, row, number`;

const out = (line = "") => process.stdout.write(`${line}\n`);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const container = await new PostgreSqlContainer("postgres:18-alpine").start();
let pool = new pg.Pool({
  connectionString: container.getConnectionUri(),
  max: 10,
});
setPool(pool);

try {
  await migrateUp(pool);
  // ALTER DATABASE (0002) only affects NEW connections: reconnect.
  await pool.end();
  pool = new pg.Pool({
    connectionString: container.getConnectionUri(),
    max: 10,
  });
  setPool(pool);

  // ---------- data ----------
  const {
    rows: [user],
  } = await pool.query(
    `INSERT INTO users (role, email, password_hash, display_name)
     VALUES ('organiser', 'bench@example.com', 'x', 'Bench') RETURNING id`,
  );
  const { rows: events } = await pool.query(
    `INSERT INTO events (organiser_id, name, venue_name, status, starts_at, on_sale_at)
     SELECT $1, 'Bench ' || g, 'Hall', 'published',
            now() + interval '30 days', now() - interval '1 day'
     FROM generate_series(1, $2) g
     RETURNING id`,
    [user.id, EVENTS],
  );
  // 10 sections x 10 rows x 50 seats = 5,000 seats per event
  await pool.query(
    `INSERT INTO event_seats (event_id, seat_id, section, row, number, price_minor)
     SELECT e.id,
            (s.sec * 500) + (s.r * 50) + s.n + 1,
            'S' || lpad(s.sec::text, 2, '0'),
            chr(65 + s.r),
            s.n + 1,
            10000
     FROM unnest($1::uuid[]) AS e(id)
     CROSS JOIN LATERAL (
       SELECT sec, r, n
       FROM generate_series(0, 9) sec, generate_series(0, 9) r, generate_series(0, 49) n
     ) s`,
    [events.map((e) => e.id)],
  );
  const target = events[0].id;
  // 20% sold; 10% held by 50 holds of 10 seats each, half of them expired
  await pool.query(
    `UPDATE event_seats SET status = 'sold' WHERE event_id = $1 AND seat_id % 5 = 0`,
    [target],
  );
  for (let h = 0; h < 50; h++) {
    const expired = h % 2 === 0;
    const {
      rows: [hold],
    } = await pool.query(
      `INSERT INTO holds (event_id, user_id, expires_at)
       VALUES ($1, $2, now() + ($3 || ' minutes')::interval) RETURNING id, expires_at`,
      [target, user.id, expired ? "-5" : "5"],
    );
    await pool.query(
      `UPDATE event_seats
       SET status = 'held', hold_id = $2, held_by = $3, held_until = $4
       WHERE event_id = $1 AND status = 'available'
         AND seat_id IN (SELECT seat_id FROM event_seats
                         WHERE event_id = $1 AND status = 'available'
                         ORDER BY seat_id LIMIT 10)`,
      [target, hold.id, user.id, hold.expires_at],
    );
  }
  await pool.query("VACUUM ANALYZE event_seats");
  const {
    rows: [{ n: totalSeats }],
  } = await pool.query("SELECT COUNT(*)::int AS n FROM event_seats");

  const explain = async (client) => {
    const { rows } = await client.query(
      `EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON) ${SEAT_MAP_SQL}`,
      [target],
    );
    return rows.map((r) => r["QUERY PLAN"]).join("\n");
  };
  const timeSeatMap = async (client, runs = 30) => {
    const times = [];
    for (let i = 0; i < runs; i++) {
      const t0 = process.hrtime.bigint();
      await client.query(SEAT_MAP_SQL, [target]);
      times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    return median(times);
  };

  out("## Setup");
  out();
  out(
    `- PostgreSQL 18 (Testcontainers), real migrations, \`VACUUM ANALYZE\` after loading.`,
  );
  out(
    `- ${EVENTS} published events x ${SEATS_PER_EVENT} seats = ${totalSeats} rows in \`event_seats\`.`,
  );
  out(
    "- Target event: 20% sold, 10% (500 seats) held by 50 holds of 10 seats, half of them expired (the view shows those as available).",
  );
  out();

  // ---------- 1. seat map BEFORE 0002: random_page_cost = 4 ----------
  // A fresh pool: ALTER DATABASE (0002) only affects new connections.
  const tuned = new pg.Pool({
    connectionString: container.getConnectionUri(),
    max: 2,
  });
  const client = await tuned.connect();
  let before;
  let beforeMs;
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL random_page_cost = 4");
    await timeSeatMap(client, 5); // warm up
    before = await explain(client);
    beforeMs = await timeSeatMap(client);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }

  // ---------- 2. seat map AFTER 0002: random_page_cost = 1.1 ----------
  const {
    rows: [setting],
  } = await tuned.query("SHOW random_page_cost");
  await timeSeatMap(tuned, 5);
  const after = await explain(tuned);
  const afterMs = await timeSeatMap(tuned);
  await tuned.end();

  out("## Seat map BEFORE (`random_page_cost = 4`, the default)");
  out();
  out("```");
  out(before);
  out("```");
  out();
  out(`Median round trip over 30 runs: **${beforeMs.toFixed(2)} ms**`);
  out();
  out(
    `## Seat map AFTER (migration 0002: \`random_page_cost = ${setting.random_page_cost}\`)`,
  );
  out();
  out("```");
  out(after);
  out("```");
  out();
  out(`Median round trip over 30 runs: **${afterMs.toFixed(2)} ms**`);
  out();

  // ---------- 3. which event_seats indexes does the app really use? ----------
  // Put back the index 0002 dropped, to show the evidence for dropping it.
  await pool.query(
    `CREATE INDEX event_seats_held_until_idx ON event_seats (held_until) WHERE status = 'held'`,
  );
  // Let the data load's pending statistics flush first, then reset them.
  await new Promise((r) => setTimeout(r, 2000));
  await pool.query("SELECT pg_stat_reset()");
  const other = events[1].id;
  for (let i = 0; i < 200; i++) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const {
        rows: [hold],
      } = await c.query(
        `INSERT INTO holds (event_id, user_id, expires_at)
         VALUES ($1, $2, now() + interval '5 minutes') RETURNING id, expires_at`,
        [other, user.id],
      );
      const seatIds = [
        ((i * 7) % SEATS_PER_EVENT) + 1,
        ((i * 7 + 3) % SEATS_PER_EVENT) + 1,
      ];
      await holdRepo.holdSeats(c, {
        eventId: other,
        seatIds,
        holdId: hold.id,
        userId: user.id,
        expiresAt: hold.expires_at,
      });
      await orderRepo.retrieveSeats(c, hold.id); // checkout reads the hold's seats
      await orderRepo.lockHeldSeatsOfHold(c, hold.id); // webhook check
      await holdRepo.releaseSeatsOfHold(c, hold.id); // release
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK");
      throw err;
    } finally {
      c.release();
    }
    if (i % 10 === 0) await findSeatsByEventId(other); // seat map reads
  }
  // stats are flushed asynchronously
  await pool.query("SELECT pg_stat_force_next_flush()");
  await new Promise((r) => setTimeout(r, 1500));
  const { rows: usage } = await pool.query(
    `SELECT indexrelname AS index, idx_scan,
            pg_size_pretty(pg_relation_size(indexrelid)) AS size
     FROM pg_stat_user_indexes
     WHERE relname = 'event_seats'
     ORDER BY indexrelname`,
  );
  const {
    rows: [hot],
  } = await pool.query(
    `SELECT n_tup_upd, n_tup_hot_upd FROM pg_stat_user_tables WHERE relname = 'event_seats'`,
  );
  out("## Which `event_seats` indexes does the app use?");
  out();
  out(
    "Workload: 200 x (hold 2 seats -> checkout read -> webhook lock -> release), plus 20 seat-map reads, all through the real repository functions.",
  );
  out();
  out("| index | idx_scan | size |");
  out("|---|---:|---:|");
  for (const u of usage) out(`| \`${u.index}\` | ${u.idx_scan} | ${u.size} |`);
  out();
  out(`Row updates: ${hot.n_tup_upd}, of which HOT: ${hot.n_tup_hot_upd}.`);
  out();

  // ---------- 4. write cost of the unused index ----------
  const cycle = async (runs) => {
    const times = [];
    for (let i = 0; i < runs; i++) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const {
          rows: [hold],
        } = await c.query(
          `INSERT INTO holds (event_id, user_id, expires_at)
           VALUES ($1, $2, now() + interval '5 minutes') RETURNING id, expires_at`,
          [other, user.id],
        );
        const t0 = process.hrtime.bigint();
        await holdRepo.holdSeats(c, {
          eventId: other,
          seatIds: [
            ((i * 11) % SEATS_PER_EVENT) + 1,
            ((i * 11 + 5) % SEATS_PER_EVENT) + 1,
          ],
          holdId: hold.id,
          userId: user.id,
          expiresAt: hold.expires_at,
        });
        await holdRepo.releaseSeatsOfHold(c, hold.id);
        times.push(Number(process.hrtime.bigint() - t0) / 1e6);
        await c.query("COMMIT");
      } finally {
        c.release();
      }
    }
    return median(times);
  };
  // The webhook/checkout lookup "seats of this hold" (lockHeldSeatsOfHold),
  // for one active hold of the target event (10 seats among 500 held).
  const HOLD_SEATS_SQL = `SELECT seat_id FROM event_seats
     WHERE hold_id = $1 AND status = 'held'
     ORDER BY seat_id FOR UPDATE`;
  const {
    rows: [targetHold],
  } = await pool.query(
    `SELECT id FROM holds WHERE event_id = $1 AND expires_at > now() LIMIT 1`,
    [target],
  );
  const holdLookup = async () => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      for (let i = 0; i < 20; i++)
        await c.query(HOLD_SEATS_SQL, [targetHold.id]);
      const { rows } = await c.query(
        `EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON) ${HOLD_SEATS_SQL}`,
        [targetHold.id],
      );
      const times = [];
      for (let i = 0; i < 200; i++) {
        const t0 = process.hrtime.bigint();
        await c.query(HOLD_SEATS_SQL, [targetHold.id]);
        times.push(Number(process.hrtime.bigint() - t0) / 1e6);
      }
      return {
        plan: rows.map((r) => r["QUERY PLAN"]).join("\n"),
        ms: median(times),
      };
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  };

  await cycle(200); // warm up
  const withIdx = await cycle(1000); // index still there (recreated above)
  const lookupWith = await holdLookup();
  await pool.query("DROP INDEX event_seats_held_until_idx");
  await pool.query("ANALYZE event_seats");
  await cycle(200);
  const withoutIdx = await cycle(1000);
  const lookupWithout = await holdLookup();
  out("## Write cost of `event_seats_held_until_idx`");
  out();
  out(
    "Median of 1,000 hold + release cycles (2 seats each), measured inside the transaction:",
  );
  out();
  out("| | median per cycle |");
  out("|---|---:|");
  out(`| with \`event_seats_held_until_idx\` | ${withIdx.toFixed(3)} ms |`);
  out(`| without it | ${withoutIdx.toFixed(3)} ms |`);
  out();
  out("## Hold lookup (`hold_id = $1 AND status = 'held'`) with / without it");
  out();
  out("With `event_seats_held_until_idx`:");
  out();
  out("```");
  out(lookupWith.plan);
  out("```");
  out();
  out(`Median of 200: **${lookupWith.ms.toFixed(3)} ms**`);
  out();
  out("Without it:");
  out();
  out("```");
  out(lookupWithout.plan);
  out("```");
  out();
  out(`Median of 200: **${lookupWithout.ms.toFixed(3)} ms**`);
} finally {
  await pool.end();
  await container.stop();
}
