import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";

// Defaults every test can rely on; tests add their own with server.use().
// Every LIST page has an empty answer by default, so no request ever leaves
// the test (a stray real 401 would sign the next test out).
export const emptyPage = (key, limit) =>
  HttpResponse.json({
    status: "success",
    data: {
      [key]: [],
      pagination: {
        page: 1,
        limit,
        total: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    },
  });

export const defaultHandlers = [
  http.get("*/api/events", () => emptyPage("events", 12)),
  http.get("*/api/events/mine", () => emptyPage("events", 10)),
  http.get("*/api/orders", () => emptyPage("orders", 10)),
];

export const server = setupServer(...defaultHandlers);
