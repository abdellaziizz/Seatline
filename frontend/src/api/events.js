import { get } from "./client.js";

export const EVENTS_PAGE_SIZE = 12;

export const eventKeys = {
  list: (page) => ["events", "list", page],
  detail: (id) => ["events", "detail", id],
  seats: (id) => ["events", "seats", id],
};

export const listEvents = ({ page = 1, limit = EVENTS_PAGE_SIZE } = {}) =>
  get(`/api/events?page=${page}&limit=${limit}`);

export const getEvent = (id) => get(`/api/events/${encodeURIComponent(id)}`);

export const getSeats = async (id) =>
  (await get(`/api/events/${encodeURIComponent(id)}/seats`)).seats;
