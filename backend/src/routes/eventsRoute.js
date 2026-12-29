import express from "express";
import validate from "../middlewares/validate.js";
import paginationSchema from "../schemas/paginationSchema.js";
import getEventSeats from "../controllers/seatController.js";
import {
  eventIdParamsSchema,
  createEventSchema,
  updateEventSchema,
} from "../schemas/eventSchema.js";
import {
  getEvents,
  getEventById,
  getMyEvents,
  getMyEvent,
  postEvent,
  deleteEvent,
  updateEvent,
} from "../controllers/eventController.js";
import { postHold } from "../controllers/holdController.js";
import { createHoldSchema } from "../schemas/holdSchema.js";
import authController from "../controllers/authController.js";
import { holdsRateLimit } from "../middlewares/rateLimit.js";
const router = express.Router();

const organiserOnly = [
  authController.protect,
  authController.requireRole("organiser"),
];

// organiser only, declared BEFORE "/:id": otherwise Express matches "mine" as
// an event id (and the uuid validation answers 400).
router.get("/mine", ...organiserOnly, validate(paginationSchema), getMyEvents);
router.get(
  "/mine/:id",
  ...organiserOnly,
  validate(eventIdParamsSchema),
  getMyEvent,
);

// public
router.get("/", validate(paginationSchema), getEvents);
router.get("/:id", validate(eventIdParamsSchema), getEventById);
router.get("/:id/seats", validate(eventIdParamsSchema), getEventSeats);

// organiser only (ownership is checked in SQL: organiser_id = req.user.id)
router.post("/", ...organiserOnly, validate(createEventSchema), postEvent);
router.patch(
  "/:id",
  ...organiserOnly,
  validate(updateEventSchema),
  updateEvent,
);
router.delete(
  "/:id",
  ...organiserOnly,
  validate(eventIdParamsSchema),
  deleteEvent,
);
// any logged-in user (NOT authController.login: that is the login handler)
// holdsRateLimit runs BEFORE protect: anonymous floods are limited by IP
// before they cost a JWT verify + DB lookup each.
router.post(
  "/:id/holds",
  holdsRateLimit,
  authController.protect,
  validate(createHoldSchema),
  postHold,
);
export default router;
