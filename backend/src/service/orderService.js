import withTransaction from "../middlewares/withTransaction.js";
import orderRepository from "../repositories/orderRepository.js";
import AppError from "../utils/appError.js";
import fakePayment from "./fakePayment.js";
const checkout = ({
  userId,
  idempotencyKey,
  requestHash,
  holdId,
  paymentMethod,
}) => {
  return withTransaction(async (client) => {
    const existingOrder = await orderRepository.findOrderByKey(
      client,
      idempotencyKey,
    );
    if (existingOrder) {
      if (existingOrder.requestHash !== requestHash) {
        throw new AppError(
          "Idempotency key already used with different request",
          422,
        );
      }
      return { order: existingOrder, replayed: true };
    }

    const hold = await orderRepository.checkHold(client, holdId, userId);
    if (!hold) {
      const existingOrder = await orderRepository.findOrderByKey(
        client,
        userId,
        idempotencyKey,
      );
      if (existingOrder) {
        if (existingOrder.requestHash !== requestHash) {
          throw new AppError(
            "Idempotency key already used with different request",
            422,
          );
        }

        return { order: existingOrder, replayed: true };
      }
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
    const { seats, totalMinor } = await orderRepository.retrieveSeats(
      client,
      holdId,
    );
    if (seats.length === 0) {
      //the same idea here with running the findbykey first
      throw new AppError("No seats available for this hold", 409);
    }
    const newOrder = await orderRepository.createOrder(client, {
      userId,
      holdId,
      eventId: hold.event_Id,
      idempotencyKey,
      totalMinor,
      currency: hold.currency,
      requestedHash: requestHash,
    });
    if (!newOrder) {
      const existingOrder = await orderRepository.findOrderByKey(
        client,
        userId,
        idempotencyKey,
      );
      if (existingOrder) {
        if (existingOrder.requestHash !== requestHash) {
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
    });
    const paymentResult = fakePayment({
      amountMinor: newOrder.totalMinor,
      currency: newOrder.currency,
      method: paymentMethod,
    });
    if (paymentResult.status === "succeeded") {
      await orderRepository.markSeatsSold(client, holdId);
      await orderRepository.insertTickets(client, {
        orderId: newOrder.id,
        eventId: newOrder.eventId,
        userId: newOrder.userId,
        seatIds: seats.map((seat) => seat.seat_id),
      });
      await orderRepository.markHoldConverted(client, holdId);
      await orderRepository.markOrderPaid(client, newOrder.id);
    }
    if (paymentResult.status === "failed") {
      await orderRepository.markOrderFailed(client, newOrder.id);
    }
  });
};
const getOrder = async (client, { orderId, userId }) => {
  const result = await orderRepository.findOrderById(client, orderId, userId);
  if (!result) {
    throw new AppError("Order not found", 404);
  }
  return result;
};
export default { checkout, getOrder };
