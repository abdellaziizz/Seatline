import { get, request } from "./client.js";

// The organiser's own events, every status, with live seat counts and
// revenue. Never cached by the API, so never kept stale here either.
export const MY_EVENTS_PAGE_SIZE = 10;

export const organiserKeys = {
  all: ["organiser"],
  list: (page) => ["organiser", "events", page],
  detail: (id) => ["organiser", "event", id],
};

export const listMyEvents = ({ page = 1, limit = MY_EVENTS_PAGE_SIZE } = {}) =>
  get(`/api/events/mine?page=${page}&limit=${limit}`);

export const getMyEvent = (id) =>
  get(`/api/events/mine/${encodeURIComponent(id)}`);

// 201: always created as a DRAFT.
export const createEvent = async (body) =>
  (await request("/api/events", { method: "POST", body })).data;

// Any of name, description, venueName, startsAt, onSaleAt, status.
// Seats and prices can never change after creation.
export const updateEvent = async ({ id, patch }) =>
  (
    await request(`/api/events/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: patch,
    })
  ).data;

// 204, or 422 BAD_REFERENCE when the event already has orders.
export const deleteEvent = async (id) => {
  await request(`/api/events/${encodeURIComponent(id)}`, { method: "DELETE" });
};
