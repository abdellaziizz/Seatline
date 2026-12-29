import * as eventRepo from "../repositories/eventRepository.js";
import {
  cachedEvent,
  cachedEventList,
  invalidateEvent,
  invalidateEventList,
} from "../cache/eventCache.js";

// ---------- reads: cache-aside ----------
// Each returns { value, hit } so the controller can set the X-Cache header.

// Named listEvents (not findEvents) so it does not clash with the
// repository function findEvents.
const loadEventList = async (page, limit) => {
  const offset = (page - 1) * limit;
  // await the Promise.all (not each item), so both queries run in parallel.
  // The order of the results matches the order of the array.
  const [total, events] = await Promise.all([
    eventRepo.countEvents(),
    eventRepo.findEvents(limit, offset),
  ]);
  //For example, 45 events and a limit of 20 produce 3 pages.
  const totalPages = Math.ceil(total / limit);
  return {
    events,
    pagination: {
      page,
      limit,
      totalPages,
      total,
      //helpers for frontend
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

const listEvents = (page, limit) =>
  cachedEventList(page, limit, () => loadEventList(page, limit));

// value is undefined when the event does not exist ("not found" is never cached)
const getEvent = (id) => cachedEvent(id, () => eventRepo.findEventsById(id));

// ---------- organiser views: straight from Postgres, never cached ----------
const listMyEvents = async (organiserId, page, limit) => {
  const [total, events] = await Promise.all([
    eventRepo.countEventsByOrganiser(organiserId),
    eventRepo.findEventsByOrganiser(organiserId, limit, (page - 1) * limit),
  ]);
  const totalPages = Math.ceil(total / limit);
  return {
    events,
    pagination: {
      page,
      limit,
      totalPages,
      total,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

// undefined when the event does not exist or belongs to someone else.
const getMyEvent = async (eventId, organiserId) => {
  const event = await eventRepo.findEventByOrganiser(eventId, organiserId);
  if (!event) return undefined;
  const sections = await eventRepo.findSectionsOfEvent(eventId);
  return { ...event, sections };
};

// ---------- writes: DATABASE first, THEN invalidate (decision 23) ----------
// Deleting the cache before the write would let a read in between put the OLD
// row back into the cache. Cache errors never fail the write (fail open).

const createEvent = async (fields) => {
  const event = await eventRepo.createEvent(fields);
  await invalidateEventList();
  return event;
};

const updateEvent = async (eventId, organiserId, fields) => {
  const event = await eventRepo.updateEvent(eventId, organiserId, fields);
  if (event) await invalidateEvent(eventId);
  return event;
};

const deleteEvent = async (eventId, organiserId) => {
  const deleted = await eventRepo.deleteEvent(eventId, organiserId);
  if (deleted) await invalidateEvent(eventId);
  return deleted;
};

// Hold logic moved to service/holdService.js
export {
  listEvents,
  getEvent,
  listMyEvents,
  getMyEvent,
  createEvent,
  updateEvent,
  deleteEvent,
};
