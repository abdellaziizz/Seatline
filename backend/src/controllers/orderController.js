import { requestHash } from "../middlewares/idempotencyKey.js";
import orderService from "../service/orderService.js";
const postOrder = async (req, res) => {
  const requestedHash = requestHash(req);
  const idempotencyKey = req.idempotencyKey;
  const { holdId, paymentMethod } = req.body;
  const result = await orderService.checkout({
    userId: req.user.id,
    idempotencyKey,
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
const getOrder = async (req, res) => {
  const { orderId } = req.params;
  const { userId } = req.user;
  const order = await orderService.getOrder({ orderId, userId });
  res.status(200).json({ status: "success", data: { order } });
};
export default { postOrder, getOrder };
