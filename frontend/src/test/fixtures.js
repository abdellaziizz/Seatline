import { http, HttpResponse } from "msw";
import { server } from "./server.js";
import { setToken } from "../auth/session.js";

export const USER = {
  id: "u1",
  email: "mona@example.com",
  display_name: "Mona Hassan",
  role: "customer",
  created_at: "2026-12-29T10:00:00.000Z",
};

export const EVENT_ID = "0190a1b2-0000-7000-8000-00000000e001";
const hoursFromNow = (h) => new Date(Date.now() + h * 3600_000).toISOString();

export const makeEvent = (overrides = {}) => ({
  id: EVENT_ID,
  name: "Cairo Jazz Night",
  description: "An evening of jazz.",
  venue_name: "Cairo Opera House",
  currency: "EGP",
  status: "published",
  starts_at: hoursFromNow(48),
  on_sale_at: hoursFromNow(-1),
  price_from_minor: 15000,
  ...overrides,
});

// VIP: rows A, B x 3 seats (ids 1-6, EGP 500). Regular: rows A, B, AA x 2
// (ids 7-12, EGP 150). Row "AA" must come AFTER "B".
export const makeSeats = (statusById = {}) => {
  const seats = [];
  let id = 1;
  for (const row of ["A", "B"])
    for (let n = 1; n <= 3; n += 1)
      seats.push({
        seat_id: id++,
        section: "VIP",
        row,
        number: n,
        price_minor: 50000,
      });
  for (const row of ["A", "AA", "B"])
    for (let n = 1; n <= 2; n += 1)
      seats.push({
        seat_id: id++,
        section: "Regular",
        row,
        number: n,
        price_minor: 15000,
      });
  return seats.map((seat) => ({
    ...seat,
    status: statusById[seat.seat_id] ?? "available",
  }));
};

export const signIn = (user = USER) => {
  setToken("test-token");
  server.use(
    http.get("*/api/auth/me", () =>
      HttpResponse.json({ status: "success", data: user }),
    ),
  );
};

export const mockEvent = (event = makeEvent()) =>
  server.use(
    http.get(`*/api/events/${event.id}`, () =>
      HttpResponse.json({ status: "success", data: event }),
    ),
  );

// seats: an array, or a function returning one (called on every request).
export const mockSeats = (seats, eventId = EVENT_ID) =>
  server.use(
    http.get(`*/api/events/${eventId}/seats`, () =>
      HttpResponse.json({
        status: "success",
        data: { eventId, seats: typeof seats === "function" ? seats() : seats },
      }),
    ),
  );

export const fail = (status, code, message = "Error", details) =>
  HttpResponse.json({ status: "fail", code, message, details }, { status });
