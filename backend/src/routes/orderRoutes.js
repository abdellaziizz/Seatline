import express from "express";
import validate from "../middlewares/validate.js";
import authController from "../controllers/authController.js";
import orderController from "../controllers/orderController.js";
import { requireIdempotencyKey } from "../middlewares/idempotencyKey.js";
import { orderSchema, orderIdSchema } from "../schemas/orderSchema.js";
import paginationSchema from "../schemas/paginationSchema.js";
const router = express.Router();
router.use(authController.protect);
router.post(
  "/",
  requireIdempotencyKey,
  validate(orderSchema),
  orderController.postOrder,
);
router.get("/", validate(paginationSchema), orderController.listOrders);
router.get("/:id", validate(orderIdSchema), orderController.getOrder);

export default router;
