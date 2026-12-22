import processWebhookEvent from "../service/webhookService.js";

// Always 2xx when the event is handled OR is a duplicate:
// a real provider retries every non-2xx response.
const handleFakePayWebhook = async (req, res) => {
  const event = req.webhookEvent;
  if (!event?.id || !event?.type || !event?.data?.providerPaymentId) {
    return res
      .status(400)
      .json({ status: "fail", code: "INVALID_EVENT", message: "Bad event" });
  }
  const result = await processWebhookEvent({
    provider: "fakepay",
    providerEventId: event.id,
    eventType: event.type,
    providerPaymentId: event.data.providerPaymentId,
    payload: event,
  });
  return res.status(200).json({ received: true, ...result });
};

export default handleFakePayWebhook;
