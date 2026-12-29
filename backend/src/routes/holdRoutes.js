import express from "express";
import validate from "../middlewares/validate.js";
import authController from "../controllers/authController.js";
import { holdsRateLimit } from "../middlewares/rateLimit.js";
import { deleteHold } from "../controllers/holdController.js";
import { holdIdParamsSchema } from "../schemas/holdSchema.js";
const router = express.Router();

// mounted at /api/holds in app.js -> DELETE /api/holds/:id
// same shared /holds budget as POST /events/:id/holds
router.delete(
  "/:id",
  holdsRateLimit,
  authController.protect,
  validate(holdIdParamsSchema),
  deleteHold,
);

export default router;
