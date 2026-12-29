import { requestHash } from "../middlewares/idempotencyKey.js";
import orderService from "../service/orderService.js";

const postOrder = async (req, res) => {
  const { holdId, paymentMethod } = req.body;
  const result = await orderService.checkout({
    userId: req.user.id,
    idempotencyKey: req.idempotencyKey, // set by requireIdempotencyKey
    requestHash: requestHash(req),
    holdId,
    paymentMethod,
  });

  // Replay -> 200 + header. New order -> 202 Accepted: it is still "pending",
  // the payment result arrives later by webhook (decision 9).
  if (result.replayed) {
    res.set("Idempotent-Replayed", "true");
    return res
      .status(200)
      .json({ status: "success", data: { order: result.order } });
  }
  return res
    .status(202)
    .json({ status: "success", data: { order: result.order } });
};

const getOrder = async (req, res) => {
  // route is /:id ; req.user is the DB row from protect -> its field is "id"
  const order = await orderService.getOrder({
    orderId: req.params.id,
    userId: req.user.id,
  });
  return res.status(200).json({ status: "success", data: { order } });
};

// GET /api/orders?page&limit (paginationSchema: defaults + coercion)
const listOrders = async (req, res) => {
  const { page, limit } = req.validated.query;
  const data = await orderService.listOrders({
    userId: req.user.id,
    page,
    limit,
  });
  return res.status(200).json({ status: "success", data });
};

export default { postOrder, getOrder, listOrders };
