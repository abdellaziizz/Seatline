import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";

// Defaults every test can rely on; tests add their own with server.use().
// The home page lists events, so an empty list is the default answer.
export const defaultHandlers = [
  http.get("*/api/events", () =>
    HttpResponse.json({
      status: "success",
      data: {
        events: [],
        pagination: {
          page: 1,
          limit: 12,
          total: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      },
    }),
  ),
];

export const server = setupServer(...defaultHandlers);
