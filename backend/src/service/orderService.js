import { getPool, withTransaction } from "../config/db.js";
import * as orderRepository from "../repositories/orderRepository.js";
import * as holdRepository from "../repositories/holdRepository.js";
import AppError from "../utils/appError.js";
import config from "../config/config.js";
import fakeProvider, { outcomeForMethod } from "./fakeProvider.js";
import webhookRepository from "../repositories/webhookRepository.js";
// request_hash is internal (used only to detect key misuse) and the client
// already knows its own idempotency_key: never send either of them.
const toPublicOrder = (order) => {
  const {
    request_hash: _requestHash,
    idempotency_key: _idempotencyKey,
    ...publicOrder
  } = order;
  return publicOrder;
};

// Same key seen before:
//   same request hash      -> replay the stored order (200)
//   different request hash -> the client reused the key for another request (422)
const replayOrThrow = (existingOrder, requestHash) => {
  if (existingOrder.request_hash !== requestHash) {
    throw new AppError(
      "Idempotency key already used with a different request",
      422,
      "IDEMPOTENCY_KEY_REUSED",
    );
  }
  return { order: toPublicOrder(existingOrder), replayed: true };
};

const checkout = async ({
  userId,
  idempotencyKey,
  requestHash,
  holdId,
  paymentMethod,
}) => {
  const result = await withTransaction(async (client) => {
    // 1. Seen this key before? -> replay (or 422)
    const existingOrder = await orderRepository.findOrderByKey(
      client,
      userId,
      idempotencyKey,
    );
    if (existingOrder) return replayOrThrow(existingOrder, requestHash);

    // 2. Lock the hold (only if it is mine, active and not expired)
    const hold = await orderRepository.checkHold(client, holdId, userId);
    if (!hold) {
      // A parallel request with the SAME key may have just committed while we
      // waited for the hold lock. This is a new statement, so in READ COMMITTED
      // it sees that commit -> replay instead of a wrong 409.
      const raceWinner = await orderRepository.findOrderByKey(
        client,
        userId,
        idempotencyKey,
      );
      if (raceWinner) return replayOrThrow(raceWinner, requestHash);

      // Decision 3: not mine (or does not exist) -> 404, don't reveal it exists.
      const holdExists = await orderRepository.holdExistsForUser(
        client,
        holdId,
        userId,
      );
      if (!holdExists) {
        throw new AppError("Hold not found", 404, "HOLD_NOT_FOUND");
      }
      throw new AppError("Hold expired or already used", 409, "HOLD_NOT_VALID");
    }

    // 3. Lock the seats of the hold and compute the total from DB prices
    const { seats, totalMinor } = await orderRepository.retrieveSeats(
      client,
      holdId,
    );
    if (seats.length === 0) {
      throw new AppError("Hold expired or already used", 409, "HOLD_NOT_VALID");
    }

    // 4. Create the order (pending). ON CONFLICT DO NOTHING -> undefined if
    //    the same key was inserted by a parallel request.
    const newOrder = await orderRepository.createOrder(client, {
      userId,
      holdId,
      eventId: hold.event_id,
      idempotencyKey,
      totalMinor,
      currency: hold.currency,
      requestedHash: requestHash,
    });
    if (!newOrder) {
      const raceWinner = await orderRepository.findOrderByKey(
        client,
        userId,
        idempotencyKey,
      );
      if (raceWinner) return replayOrThrow(raceWinner, requestHash);
      throw new AppError("Unable to create order", 409, "ORDER_CONFLICT");
    }

    await orderRepository.insertOrderItems(client, {
      orderId: newOrder.id,
      eventId: hold.event_id,
      seats,
    });
    // 5. Ask the provider for a payment intent. The RESULT comes later, by webhook.
    const { providerPaymentId } = fakeProvider.createPaymentIntent();

    // 6. Payment window: hold + seats stay reserved while the client pays.
    await orderRepository.extendHold(
      client,
      holdId,
      config.paymentWindowSeconds,
    );
    await orderRepository.insertPayment(client, {
      orderId: newOrder.id,
      amountMinor: totalMinor,
      currency: hold.currency,
      status: "pending",
      providerRef: providerPaymentId,
    });

    const pendingOrder = await orderRepository.findOrderById(
      client,
      newOrder.id,
      userId,
    );
    return {
      order: toPublicOrder(pendingOrder),
      replayed: false,
      providerPaymentId,
    };
  });

  // AFTER the commit: if the webhook arrived before COMMIT, the webhook's
  // transaction could not see the payment row yet. Only for NEW orders.
  if (!result.replayed) {
    fakeProvider.deliverWebhook({
      providerPaymentId: result.providerPaymentId,
      orderId: result.order.id,
      outcome: outcomeForMethod(paymentMethod),
    });
  }
  // providerPaymentId is internal: don't send it to the client.
  return { order: result.order, replayed: result.replayed };
};

// Read-only: no transaction needed, the pool has the same .query() as a client.
const getOrder = async ({ orderId, userId }) => {
  const order = await orderRepository.findOrderDetails(
    getPool(),
    orderId,
    userId,
  );
  if (!order) {
    throw new AppError("Order not found", 404, "ORDER_NOT_FOUND");
  }
  return toPublicOrder(order);
};
// The signed-in user's orders, newest first. Same pagination shape as events.
const listOrders = async ({ userId, page, limit }) => {
  const pool = getPool();
  const [total, orders] = await Promise.all([
    orderRepository.countOrdersByUser(pool, userId),
    orderRepository.findOrdersByUser(pool, userId, limit, (page - 1) * limit),
  ]);
  const totalPages = Math.ceil(total / limit);
  return {
    orders: orders.map(toPublicOrder),
    pagination: {
      page,
      limit,
      totalPages,
      total,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

const completePaidOrder = async (client, { order, payment }) => {
  const holdId = order.hold_id;
  const seatIds = await orderRepository.findOrderSeatIds(client, order.id);

  // CHECK first, SELL after. If the payment arrived after the window and
  // another user took some seats, sell nothing: fail + refund (decision 16).
  // (Selling first would leave the remaining seats 'sold' with no ticket.)
  const stillHeld = holdId
    ? await orderRepository.lockHeldSeatsOfHold(client, holdId)
    : [];
  if (stillHeld.length !== seatIds.length) {
    const failedOrder = await completeFailedOrder(client, order, "seats_lost");
    await webhookRepository.markPaymentStatus(client, payment.id, "refunded");
    // RETURN, don't throw: the failure + refund must be committed.
    return failedOrder;
  }

  // Success: seats sold, tickets issued, hold converted, order paid
  await orderRepository.markSeatsSold(client, holdId);
  await orderRepository.insertTickets(client, {
    orderId: order.id,
    eventId: order.event_id,
    userId: order.user_id,
    seatIds,
  });
  await orderRepository.markHoldConverted(client, holdId);
  const paidOrder = await orderRepository.markOrderPaid(client, order.id);
  return toPublicOrder(paidOrder);
};
const completeFailedOrder = async (client, order, reason) => {
  // Declined: order failed, no tickets. The hold is RELEASED (decision 5):
  //     UNIQUE(hold_id) means this hold can never get a second order anyway.
  //     We RETURN (not throw) so the failed order + payment are committed.
  const holdId = order.hold_id;
  if (holdId) {
    await orderRepository.releaseHoldOfOrder(client, holdId);
    // only seats that still belong to THIS hold are touched
    await holdRepository.releaseSeatsOfHold(client, holdId);
  }
  const failedOrder = await orderRepository.markOrderFailed(
    client,
    order.id,
    reason,
  );
  return toPublicOrder(failedOrder);
};

export default {
  checkout,
  getOrder,
  listOrders,
  completePaidOrder,
  completeFailedOrder,
};
