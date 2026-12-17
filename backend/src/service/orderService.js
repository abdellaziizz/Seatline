import { getPool, withTransaction } from "../config/db.js";
import * as orderRepository from "../repositories/orderRepository.js";
import * as holdRepository from "../repositories/holdRepository.js";
import AppError from "../utils/appError.js";
import fakeProvider from "./fakeProvider.js";
// request_hash is internal (used only to detect key misuse): never send it.
const toPublicOrder = (order) => {
  const { request_hash: _requestHash, ...publicOrder } = order;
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

const checkout = ({
  userId,
  idempotencyKey,
  requestHash,
  holdId,
  paymentMethod,
}) => {
  return withTransaction(async (client) => {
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
    const { providerPaymentId } = fakeProvider.createPaymentIntent({
      orderId: newOrder.id,
      amountMinor: newOrder.totalMinor,
      currency: newOrder.currency,
      method: paymentMethod,
    });
    // 5. Charge (synchronous fake provider) and record the attempt either way

    //we don't make the seats gone while the client pay
    await client.query(
      `UPDATE holds SET expires_at = NOW()+($1 * INTERVAL '1 second') WHERE id =$2`,
      [process.env.HOLD_INTERVAL, holdId],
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
    );
    return { order: toPublicOrder(pendingOrder), replayed: false };
  });
};

// Read-only: no transaction needed, the pool has the same .query() as a client.
const getOrder = async ({ orderId, userId }) => {
  const order = await orderRepository.findOrderById(getPool(), orderId, userId);
  if (!order) {
    throw new AppError("Order not found", 404, "ORDER_NOT_FOUND");
  }
  return toPublicOrder(order);
};
const completePaidOrder = async (client, order) => {
  // 6a. Success: seats sold, tickets issued, hold converted, order paid
  // if (paymentResult.status === "succeeded") {
  //   await orderRepository.markSeatsSold(client, holdId);
  //   await orderRepository.insertTickets(client, {
  //     orderId: newOrder.id,
  //     eventId: hold.event_id,
  //     userId,
  //     seatIds: seats.map((seat) => seat.seat_id),
  //   });
  //   await orderRepository.markHoldConverted(client, holdId);
  //   const paidOrder = await orderRepository.markOrderPaid(
  //     client,
  //     newOrder.id,
  //   );
  //   return { order: toPublicOrder(paidOrder), replayed: false };
  // }
};
const completeFailedOrder = (client, order, reason) => {
  // 6b. Declined: order failed, no tickets. The hold is RELEASED (decision 5):
  //     UNIQUE(hold_id) means this hold can never get a second order anyway.
  //     We RETURN (not throw) so the failed order + payment are committed.
  // await holdRepository.markHoldReleased(client, holdId, userId);
  // await holdRepository.releaseSeatsOfHold(client, holdId);
  // const failedOrder = await orderRepository.markOrderFailed(
  //   client,
  //   newOrder.id,
  //   "payment_declined",
  // );
};

export default { checkout, getOrder, completePaidOrder, completeFailedOrder };
