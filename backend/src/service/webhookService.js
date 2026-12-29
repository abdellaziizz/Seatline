import { withTransaction } from "../config/db.js";
import webhookRepository from "../repositories/webhookRepository.js";
import AppError from "../utils/appError.js";
import orderService from "./orderService.js";
import { PAYMENT_SUCCEEDED, PAYMENT_FAILED } from "./fakeProvider.js";

// The webhook only knows providerPaymentId. Everything else is rebuilt from the
// DATABASE by following the foreign keys:
//   providerPaymentId -> payment -> payment.order_id -> order (FOR UPDATE)
//   -> order.hold_id / user_id / event_id -> order_items (seat ids)
const processWebhookEvent = ({
  provider,
  providerEventId,
  eventType,
  providerPaymentId,
  payload,
}) => {
  return withTransaction(async (client) => {
    // 1. Record the event. Already recorded -> duplicate delivery -> nothing to do.
    const hookEvent = await webhookRepository.insertWebhookEvent(client, {
      provider,
      providerEventId,
      eventType,
      payload,
    });
    if (!hookEvent) return { duplicate: true };

    // 2. Find the payment this event is about.
    const found = await webhookRepository.findPaymentByProviderId(client, {
      provider,
      providerPaymentId,
    });
    if (!found) {
      // Throw -> rollback (the event row too), so a retry can try again
      throw new AppError("Payment not found", 404, "PAYMENT_NOT_FOUND");
    }

    // 3. Lock in the global order: hold -> order -> payment (same as the
    //    sweeper), so the two can never deadlock. Trust payment.order_id,
    //    NOT the orderId in the payload.
    const unlockedOrder = await webhookRepository.findOrderById(
      client,
      found.order_id,
    );
    if (unlockedOrder.hold_id) {
      await webhookRepository.lockHold(client, unlockedOrder.hold_id);
    }
    const order = await webhookRepository.findOrderForUpdate(
      client,
      found.order_id,
    );
    const payment = await webhookRepository.lockPayment(client, found.id);

    // 4. State machine: only pending -> paid / failed. Anything else is a late
    //    or repeated event: acknowledge it, change nothing...
    if (order.status !== "pending") {
      // ...except money: the provider says it CHARGED, but the order already
      // failed (e.g. the sweeper timed it out) -> refund (decision 16).
      let refunded = false;
      if (
        eventType === PAYMENT_SUCCEEDED &&
        order.status === "failed" &&
        payment.status !== "refunded"
      ) {
        await webhookRepository.markPaymentStatus(
          client,
          payment.id,
          "refunded",
        );
        refunded = true;
      }
      await webhookRepository.markWebhookEventProcessed(client, hookEvent.id);
      return { ignored: true, orderStatus: order.status, refunded };
    }

    let updatedOrder;
    if (eventType === PAYMENT_SUCCEEDED) {
      await webhookRepository.markPaymentStatus(
        client,
        payment.id,
        "succeeded",
      );
      updatedOrder = await orderService.completePaidOrder(client, {
        order,
        payment,
      });
    } else if (eventType === PAYMENT_FAILED) {
      await webhookRepository.markPaymentStatus(client, payment.id, "failed");
      updatedOrder = await orderService.completeFailedOrder(
        client,
        order,
        "payment_declined",
      );
    } else {
      throw new AppError(
        `Unknown event type ${eventType}`,
        400,
        "UNKNOWN_EVENT_TYPE",
      );
    }

    await webhookRepository.markWebhookEventProcessed(client, hookEvent.id);
    return { orderId: updatedOrder.id, orderStatus: updatedOrder.status };
  });
};

export default processWebhookEvent;
