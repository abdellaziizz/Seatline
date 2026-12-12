import requestHash from "../middlewares/idempotencyKey.js";
import orderRepository from "../repositories/orderRepository.js";
import orderService from "../service/orderService.js";
const postOrder = async (req, res, next) => {
  const requestedHash = await requestHash(req);
  const idempotencykey = req.idempotencykey;
  const { holdId, paymentMethod } = req.body;
  const result = orderService.checkout({
    userId: req.user.id,
    idempotencykey,
    requestedHash,
    holdId,
    paymentMethod,
  });
  if (result.replayed) {
    res.status(200).json({
      status: "success",
      data: { order: result.order, replayed: true },
    });
  } else {
    res.status(201).json({ status: "success", data: { order: result.order } });
  }
};
const getOrder = async (req, res, next) => {
  const { orderId } = req.params;
  const { userId } = req.user;
  // how do i add the client ?
  const order = await orderRepository.findOrderById(
    req.dbClient,
    orderId,
    userId,
  );
  res.status(200).json({ status: "success", data: { order } });
};
export default { postOrder, getOrder };
