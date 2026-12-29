import * as eventService from "../service/eventService.js";
import AppError from "../utils/appError.js";

// X-Cache: HIT | MISS -> easy to see the cache working (curl -i, tests).
const setCacheHeader = (res, hit) => res.set("X-Cache", hit ? "HIT" : "MISS");

const getEvents = async (req, res) => {
  // Express 5: req.query is read-only, so validate() puts the parsed
  // (coerced + defaulted) values in req.validated.query instead.
  const { page, limit } = req.validated.query;
  const { value, hit } = await eventService.listEvents(page, limit);
  setCacheHeader(res, hit);
  return res.status(200).json({ status: "success", data: value });
};

const getEventById = async (req, res, next) => {
  const { value: event, hit } = await eventService.getEvent(req.params.id);
  if (!event) return next(new AppError("Event not found", 404, "NOT_FOUND"));
  setCacheHeader(res, hit);
  return res.status(200).json({ status: "success", data: event });
};

// GET /api/events/mine: the organiser's own events, every status. No X-Cache
// header: these are never cached.
const getMyEvents = async (req, res) => {
  const { page, limit } = req.validated.query;
  const data = await eventService.listMyEvents(req.user.id, page, limit);
  return res.status(200).json({ status: "success", data });
};

const getMyEvent = async (req, res, next) => {
  const event = await eventService.getMyEvent(req.params.id, req.user.id);
  // Not found OR not the owner -> same 404 (don't reveal that it exists).
  if (!event) return next(new AppError("Event not found", 404, "NOT_FOUND"));
  return res.status(200).json({ status: "success", data: event });
};

const postEvent = async (req, res) => {
  // organiserId comes from the verified token (req.user), never from the body.
  // If the insert fails it throws, and the error handler deals with it.
  const event = await eventService.createEvent({
    ...req.validated.body,
    organiserId: req.user.id,
  });
  return res.status(201).json({ status: "success", data: event });
};

const updateEvent = async (req, res, next) => {
  const event = await eventService.updateEvent(
    req.params.id,
    req.user.id,
    req.validated.body,
  );
  // Not found OR not the owner -> same 404 (don't reveal that it exists).
  if (!event) return next(new AppError("Event not found", 404, "NOT_FOUND"));
  return res.status(200).json({ status: "success", data: event });
};

const deleteEvent = async (req, res, next) => {
  const deleted = await eventService.deleteEvent(req.params.id, req.user.id);
  if (!deleted) {
    return next(new AppError("Event not found", 404, "NOT_FOUND"));
  }
  // 204 = No Content: the response must not have a body.
  return res.status(204).end();
};
// Hold handlers moved to controllers/holdController.js
export {
  getEvents,
  getEventById,
  getMyEvents,
  getMyEvent,
  postEvent,
  deleteEvent,
  updateEvent,
};
