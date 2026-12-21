import crypto from "node:crypto";
//create the provider paymentId only
const createPaymentIntent = () => {
  const providerPaymentId = `fakepay_${crypto.randomUUID()}`;
  return { providerPaymentId };
};
//Creates the payment event and signs its raw body using HMAC-SHA256.
//must be timestamp to prevent older requests
const buildWebhook = ({ providerPaymentId, orderId, outcome }) => {
  const event = {
    id: `${crypto.randomUUID()}`,
    type: outcome === "succeeded" ? "succeded" : "failed",
    data: { providerPaymentId, orderId },
  };
  const rawBody = JSON.stringify(event);
  //unix seconds to prevent reply attacks "old valid webhook"
  const timestamp = Math.floor(Date.now() / 1000);
  const signedPayload = `${timestamp}.${rawBody}`;
  const signature = crypto
    .createHmac("sha256", config.webhookSecret)
    .update(signedPayload)
    .digest("hex");
  return {
    rawBody,
    headers: {
      "Content-Type": "application/json",
      "Fakepay-Signature": `t=${timestamp},v1=${signature}`,
    },
  };
};
//POST 'fecth()' the fakepay after setTimeOut
const deliverWebHook = async ({ providerPaymentId, orderId, outcome }) => {
  if (process.env.NODE_ENV !== "development") return;
  const { rawBody, headers } = builbWebHook(providerPaymentId);
  await fetch(`${process.env.APP_URL}/api/webhooks/fakepay`, {
    method: "POST",
    headers,
    body: rawBody,
  });
};
export default { createPaymentIntent, builbWebHook, deliverWebHook };
