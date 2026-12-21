const insertEvnent = async (
  client,
  { provider, provider_event_id, event_type, payload },
) => {
  const result = await client.query(
    `INSERT INTO webhook_events (provider,provider_event_id ,event_type, payload) 
     VALUES( $1,$2,$3,$4) 
     ON CONFLICT (provider, provider_event_id)
      DO NOTHING
      RETURNING id`,

    [provider, provider_event_id, event_type, payload],
  );
  return result.rows[0];
};
const findPaymentByProviderid = async (
  client,
  { provider, providerPaymentId },
) => {
  const result = await client.query(
    `SELECT * FROM payments WHERE provider_payment_id =$1 AND provider =$2 FOR UPDATE;`,
  );
  return result.rows[0];
};
const findOrderForUpdate = async (client, orderId) => {
  const result = await client.query(
    `SELECT *
     FROM orders
     WHERE id = $1
     FOR UPDATE`,
    [orderId],
  );

  return result.rows[0] ?? null;
};
const markWebhookEventProcessed = async (client, eventId) => {
  await client.query(
    `INSERT INTO webhook_events (processed_at) VALUES (app_now());`,
  );
};
export default {
  insertEvnent,
  findPaymentByProviderid,
  findOrderForUpdate,
  markWebhookEventProcessed,
};
