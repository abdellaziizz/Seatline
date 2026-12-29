// Helpers to act as the fake payment provider in tests.
import api from "./api.js";
import fakeProvider from "../../src/service/fakeProvider.js";

// The provider_payment_id the checkout stored for this order.
export const getProviderPaymentId = async (pool, orderId) => {
  const { rows } = await pool.query(
    `SELECT provider_payment_id FROM payments WHERE order_id = $1`,
    [orderId],
  );
  return rows[0].provider_payment_id;
};

// POST a (signed) webhook built by buildWebhook().
export const sendWebhook = (webhook) =>
  api()
    .post("/api/webhooks/fakepay")
    .set(webhook.headers)
    .send(webhook.rawBody);

// Build + send a correctly signed webhook for an order.
// options: { timestamp, eventId } to create old or duplicate events.
export const payViaWebhook = async (pool, orderId, outcome, options = {}) => {
  const providerPaymentId = await getProviderPaymentId(pool, orderId);
  const webhook = fakeProvider.buildWebhook({
    providerPaymentId,
    orderId,
    outcome,
    ...options,
  });
  const res = await sendWebhook(webhook);
  return { res, webhook };
};
