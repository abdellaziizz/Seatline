// ON CONFLICT DO NOTHING -> undefined when this provider event was already
// recorded (duplicate delivery). Same idea as the idempotency key.
const insertWebhookEvent = async (
  client,
  { provider, providerEventId, eventType, payload },
) => {
  const result = await client.query(
    `INSERT INTO webhook_events (provider, provider_event_id, event_type, payload)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (provider, provider_event_id) DO NOTHING
     RETURNING id`,
    [provider, providerEventId, eventType, payload],
  );
  return result.rows[0];
};

const findPaymentByProviderId = async (
  client,
  { provider, providerPaymentId },
) => {
  const result = await client.query(
    `SELECT * FROM payments
     WHERE provider_payment_id = $1 AND provider = $2
     FOR UPDATE`,
    [providerPaymentId, provider],
  );
  return result.rows[0];
};

const findOrderForUpdate = async (client, orderId) => {
  const result = await client.query(
    `SELECT * FROM orders WHERE id = $1 FOR UPDATE`,
    [orderId],
  );
  return result.rows[0];
};

const markWebhookEventProcessed = async (client, eventId) => {
  await client.query(
    `UPDATE webhook_events SET processed_at = app_now() WHERE id = $1`,
    [eventId],
  );
};

const markPaymentStatus = async (client, paymentId, status) => {
  const result = await client.query(
    `UPDATE payments SET status = $2, updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [paymentId, status],
  );
  return result.rows[0];
};

export default {
  insertWebhookEvent,
  findPaymentByProviderId,
  findOrderForUpdate,
  markWebhookEventProcessed,
  markPaymentStatus,
};
