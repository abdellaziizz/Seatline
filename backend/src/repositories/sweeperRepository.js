// Step 1 of a sweep: claim a batch of expired, still-active holds.
// SKIP LOCKED: rows locked by someone else (a checkout, a webhook, another
// sweeper) are skipped instead of waited for -> sweepers never block the app
// and two sweepers never sweep the same hold.
const lockExpiredHolds = async (client, batchSize) => {
  const result = await client.query(
    `SELECT id FROM holds
     WHERE status = 'active' AND expires_at <= app_now()
     ORDER BY expires_at
     LIMIT $1
     FOR UPDATE SKIP LOCKED`,
    [batchSize],
  );
  return result.rows.map((row) => row.id);
};

const markHoldsExpired = async (client, holdIds) => {
  const result = await client.query(
    `UPDATE holds SET status = 'expired' WHERE id = ANY($1::uuid[])`,
    [holdIds],
  );
  return result.rowCount;
};

// Pending orders whose payment window is over -> failed (payment_timeout).
const failPendingOrdersOfHolds = async (client, holdIds) => {
  const result = await client.query(
    `UPDATE orders
     SET status = 'failed', failure_reason = 'payment_timeout'
     WHERE status = 'pending' AND hold_id = ANY($1::uuid[])
     RETURNING id`,
    [holdIds],
  );
  return result.rows.map((row) => row.id);
};

const failPendingPaymentsOfOrders = async (client, orderIds) => {
  const result = await client.query(
    `UPDATE payments SET status = 'failed', updated_at = now()
     WHERE order_id = ANY($1::uuid[]) AND status = 'pending'`,
    [orderIds],
  );
  return result.rowCount;
};

// Only seats that still belong to these holds (someone may have taken an
// expired seat already: it then has a different hold_id and is not touched).
const releaseSeatsOfHolds = async (client, holdIds) => {
  const result = await client.query(
    `UPDATE event_seats
     SET status     = 'available',
         hold_id    = NULL,
         held_by    = NULL,
         held_until = NULL,
         version    = version + 1
     WHERE hold_id = ANY($1::uuid[])
       AND status = 'held'
     RETURNING seat_id`,
    [holdIds],
  );
  return result.rows.map((row) => row.seat_id);
};

export default {
  lockExpiredHolds,
  markHoldsExpired,
  failPendingOrdersOfHolds,
  failPendingPaymentsOfOrders,
  releaseSeatsOfHolds,
};
