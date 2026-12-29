CREATE INDEX IF NOT EXISTS event_seats_held_until_idx
  ON event_seats (held_until)
  WHERE status = 'held';

DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I RESET random_page_cost', current_database());
END
$$;
