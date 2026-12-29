-- 0002: seat-map tuning (Day 11). Measurements: docs/explain.md
--
-- 1. random_page_cost 4 -> 1.1 for this database.
--    The default (4) models spinning disks. With it, the planner ignores
--    event_seats_position_key for the seat map and does bitmap scan + Sort;
--    the text Sort alone was ~4 of the ~5 ms. With 1.1 (SSD / cached data)
--    it picks the ordered index scan: no Sort, ~3-4x faster, same query.
--    Applies to NEW connections (restart the API after migrating).
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET random_page_cost = 1.1', current_database());
END
$$;

-- 2. Drop an index that only makes things slower.
--    It was meant for an expiry sweeper scanning event_seats, but the sweeper
--    scans holds (holds_active_expires_idx). The planner DOES pick it for the
--    "seats of this hold" lookups (hold_id = $1 AND status = 'held'), but only
--    to BitmapAnd every held seat with event_seats_hold_id_idx, which already
--    finds the exact rows. Measured: that lookup 0.164 -> 0.103 ms without it,
--    and every hold/release UPDATE ~10% cheaper (one index less to maintain).
DROP INDEX IF EXISTS event_seats_held_until_idx;
