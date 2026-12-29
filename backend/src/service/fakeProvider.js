import crypto from "node:crypto";
import config from "../config/config.js";
import { logger } from "../log.js";

// Event types: the webhook service compares these exact strings.
export const PAYMENT_SUCCEEDED = "payment.succeeded";
export const PAYMENT_FAILED = "payment.failed";

// The client's choice decides what the fake provider will report later.
export const outcomeForMethod = (method) =>
  method === "fake_ok" ? "succeeded" : "failed";

//create the provider paymentId only
const createPaymentIntent = () => {
  const providerPaymentId = `fakepay_${crypto.randomUUID()}`;
  return { providerPaymentId };
};

// The signature format, in ONE place: used by buildWebhook, by the
// verifyWebhookSignature middleware and by the tests.
// HMAC-SHA256 over `${timestamp}.${rawBody}` with the shared secret.
export const signPayload = (
  timestamp,
  rawBody,
  secret = config.webhookSecret,
) =>
  crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");

//Creates the payment event and signs its raw body using HMAC-SHA256.
//must be timestamp to prevent older requests
const buildWebhook = ({
  providerPaymentId,
  orderId,
  outcome,
  timestamp = Math.floor(Date.now() / 1000), // unix seconds (replay protection)
  eventId = `evt_${crypto.randomUUID()}`,
}) => {
  const event = {
    id: eventId,
    type: outcome === "succeeded" ? PAYMENT_SUCCEEDED : PAYMENT_FAILED,
    data: { providerPaymentId, orderId },
  };
  const rawBody = JSON.stringify(event);
  const signature = signPayload(timestamp, rawBody);
  return {
    rawBody,
    headers: {
      "Content-Type": "application/json",
      "Fakepay-Signature": `t=${timestamp},v1=${signature}`,
    },
  };
};

// POST the signed webhook to ourselves after a short delay, like a real
// provider would. Only when FAKE_PROVIDER_ENABLED (default: development):
// without it a deployed demo would leave every order pending until the
// sweeper fails it. Tests send webhooks themselves.
// Errors are only logged: an unhandled rejection would shut the server down.
const deliverWebhook = ({
  providerPaymentId,
  orderId,
  outcome,
  delayMs = 2000,
}) => {
  if (!config.fakeProviderEnabled) return;
  setTimeout(() => {
    const { rawBody, headers } = buildWebhook({
      providerPaymentId,
      orderId,
      outcome,
    });
    fetch(`${config.appUrl}/api/webhooks/fakepay`, {
      method: "POST",
      headers,
      body: rawBody,
    }).catch((err) => logger.error({ err }, "fake webhook delivery failed"));
  }, delayMs).unref();
};

export default { createPaymentIntent, buildWebhook, deliverWebhook };
