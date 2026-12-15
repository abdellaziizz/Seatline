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

  // Decision 3: replay -> 200 + header, new order -> 201.
  // The body is the same in both cases.
  if (result.replayed) {
    res.set("Idempotent-Replayed", "true");
    return res
      .status(200)
      .json({ status: "success", data: { order: result.order } });
  }
  return res
    .status(201)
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

export default { postOrder, getOrder };
