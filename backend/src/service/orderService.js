import withTransaction from "../config/config.js";
import * as orderRepository from "../repositories/orderRepository.js";
import AppError from "../utils/appError.js";
import fakePayment from "./fakePayment.js";
import { getPool } from "../config/db.js";
const checkout = ({
  userId,
  idempotencyKey,
  request_Hash,
  holdId,
  paymentMethod,
}) => {
  return withTransaction(async (client) => {
    //1.find the order by idempotency key
    const existingOrder = await orderRepository.findOrderByKey(
      client,
      userId,
      idempotencyKey,
    );
    if (existingOrder) {
      if (existingOrder.requestHash !== request_Hash) {
        throw new AppError(
          "Idempotency key already used with different request",
          422,
        );
      }
      return { order: existingOrder, replayed: true };
    }
    // 2. check if the hold is valid
    const hold = await orderRepository.checkHold(client, holdId, userId);
    if (!hold) {
      const existingOrder = await orderRepository.findOrderByKey(
        client,
        userId,
        idempotencyKey,
      );
      if (existingOrder) {
        if (existingOrder.requestHash !== request_Hash) {
          throw new AppError(
            "Idempotency key already used with different request",
            422,
          );
        }

        return { order: existingOrder, replayed: true };
      }
      //3. check if the hold exists for this user
      const holdExists = await orderRepository.holdExistsForUser(
        client,
        holdId,
        userId,
      );

      if (!holdExists) {
        throw new AppError("Hold not found", 404);
      }
      throw new AppError("Hold expired or unavailable", 409);
    }
    //4. retrieve the seats for this hold
    const { seats, totalMinor } = await orderRepository.retrieveSeats(
      client,
      holdId,
    );
    if (seats.length === 0) {
      //the same idea here with running the findbykey first
      throw new AppError("No seats available for this hold", 409);
    }
    //5. create the order
    const newOrder = await orderRepository.createOrder(client, {
      userId,
      holdId,
      eventId: hold.event_id,
      idempotencyKey,
      totalMinor,
      currency: hold.currency,
      requestedHash: request_Hash,
    });
    if (!newOrder) {
      const existingOrder = await orderRepository.findOrderByKey(
        client,
        userId,
        idempotencyKey,
      );
      if (existingOrder) {
        if (existingOrder.requestHash !== request_Hash) {
          throw new AppError(
            "Idempotency key already used with different request",
            422,
          );
        }
        return { order: existingOrder, replayed: true };
      }
      throw new AppError("Unable to create order", 409);
    }
    const orderItems = await orderRepository.insertOrderItems(client, {
      orderId: newOrder.id,
      seats,
      eventId: newOrder.event_id,
    });
    const paymentResult = fakePayment({
      amountMinor: newOrder.total_minor,
      currency: newOrder.currency,
      method: paymentMethod,
    });
    // i need to return from the transaction to commit
    if (paymentResult.status === "succeeded") {
      await orderRepository.markSeatsSold(client, holdId);
      await orderRepository.insertTickets(client, {
        orderId: newOrder.id,
        eventId: newOrder.event_id,
        userId: newOrder.user_id,
        seatIds: seats.map((seat) => seat.seat_id),
      });
      await orderRepository.markHoldConverted(client, holdId);
      await orderRepository.markOrderPaid(client, newOrder.id);
      await orderRepository.insertPayment(client, {
        orderId: newOrder.id,
        amountMinor: newOrder.total_minor,
        currency: newOrder.currency,
        status: paymentResult.status,
        providerRef: paymentResult.providerRef,
      });
    }
    if (paymentResult.status === "failed") {
      await orderRepository.markOrderFailed(client, newOrder.id);
    }
  });
};
const getOrder = async ({ orderId, userId }) => {
  const result = await orderRepository.findOrderById(
    getPool(),
    orderId,
    userId,
  );
  if (!result) {
    throw new AppError("Order not found", 404);
  }
  return result;
};
export default { checkout, getOrder };
