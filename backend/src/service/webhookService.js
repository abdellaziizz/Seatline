import { withTransaction } from "../config/db.js";
import webhookRepository from "../repositories/webhookRepository.js";
import AppError from "../utils/appError.js";
import orderService from "./orderService.js";
const processWebhookEvent = ({
  provider,
  providerEventId,
  eventType,
  payload,
  orderId,
}) => {
  return withTransaction(async (client) => {
    //1.insert webhook_Event
    const hookEvent = await webhookRepository.insertEvnent(client, {
      provider,
      provider_event_id: providerEventId,
      event_type: eventType,
      payload,
    });
    if (!hookEvent) {
      throw new AppError("duplicate", 409);
    }
    //how do i get the providerPaymentId ?
    const payment = await webhookRepository.findPaymentByProviderid(client, {
      provider,
    });
    const order = await webhookRepository.findOrderForUpdate(client, orderId);
    if (order.status !== "pending") return;
    if (order.status !== "succeeded") {
      orderService.completePaidOrder(client, order);
    }
    if (order.status !== "succeeded") {
      orderService.completeFailedOrder(client, { order, reason });
    }
    webhookRepository.markWebhookEventProcessed(client, eventId);
  });
};
