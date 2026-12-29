import express from "express";
import systemController from "../controllers/systemController.js";
const router = express.Router();

router.get("/summary", systemController.getSummary);

export default router;
