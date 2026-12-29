import { getPool } from "../config/db.js";

// Holds that still block seats right now. An expired hold is NOT active, even
// before the sweeper has marked it (lazy expiry, on the database clock).
// Uses the partial index holds_active_expires_idx.
const countActiveHolds = async () => {
  const result = await getPool().query(
    `SELECT count(*)::int AS active
     FROM holds
     WHERE status = 'active' AND expires_at > app_now()`,
  );
  return result.rows[0].active;
};

export default { countActiveHolds };
