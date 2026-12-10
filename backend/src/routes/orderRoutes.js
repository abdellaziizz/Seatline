import express from "express";
import validate from "../middlewares/validate.js";
import authController from "../controllers/authController.js";
import orderController from "../controllers/orderController.js";
import {
  requireIdempotencyKey,
  requestHash,
} from "../middlewares/idempotencyKey.js";
import orderSchema from "../schemas/orderSchema.js";
const router = express.Router();
router.use(authController.protect);
router.post(
  "/",
  validate(orderSchema),
  requireIdempotencyKey,
  orderController.postOrder,
);
router.get("/:id", orderController.getOrder);
router.post(
  "/",
  requireIdempotencyKey,
  validate(orderSchema),
  orderController.postOrder,
);
export default router;
