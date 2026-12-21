import express from "express";
import verifyWebhook from "../middlewares/verifyWebhookSignature.js";
import webhookController from "../controllers/webhookController.js";
const router = express.Router();
router.post("/fakepay", verifyWebhook, webhookController);
export default router;
