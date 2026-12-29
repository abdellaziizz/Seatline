import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../test/server.js";
import { renderApp } from "../../test/utils.jsx";
import { fail } from "../../test/fixtures.js";

const BOUNDS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, null];
const SUMMARY = {
  requests: { total: 1234, serverErrors: 2, serverErrorRate: 2 / 1234 },
  latency: {
    p95Ms: 23.7,
    buckets: BOUNDS.map((leMs, i) => ({
      leMs,
      count: Math.min(1234, 600 + i * 200),
    })),
  },
  cache: { hits: 490, misses: 10, hitRate: 0.98 },
  holds: { succeeded: 40, conflicted: 17, active: 3 },
  rateLimited: 5,
};

const mockSystem = ({ summary, health } = {}) =>
  server.use(
    http.get(
      "*/api/system/summary",
      summary ??
        (() => HttpResponse.json({ status: "success", data: SUMMARY })),
    ),
    http.get(
      "*/health",
      health ??
        (() =>
          HttpResponse.json({
            status: "success",
            services: { postgres: "ok", redis: "ok" },
          })),
    ),
  );

const serviceCard = (name) =>
  screen.getByRole("heading", { name }).closest("article");

describe("system dashboard", () => {
  it("shows the real totals, service health and seat holds", async () => {
    mockSystem({
      // /health answers 503 when a service is down; it is NOT an error page
      health: () =>
        HttpResponse.json(
          {
            status: "error",
            services: { postgres: "ok", redis: "unreachable" },
          },
          { status: 503 },
        ),
    });
    renderApp("/system");

    const tiles = await screen.findByRole("region", {
      name: "Key system numbers",
    });
    expect(within(tiles).getByText("1,234")).toBeInTheDocument();
    expect(within(tiles).getByText("24 ms")).toBeInTheDocument();
    expect(within(tiles).getByText("0.16%")).toBeInTheDocument();
    expect(within(tiles).getByText("98.0%")).toBeInTheDocument();
    expect(within(tiles).getByText("3")).toBeInTheDocument();
    // no invented "uptime" or "sample data" figures
    expect(screen.queryByText(/uptime|sample data/i)).not.toBeInTheDocument();

    expect(
      await within(serviceCard("Redis")).findByText("Unreachable"),
    ).toBeInTheDocument();
    expect(
      within(serviceCard("PostgreSQL")).getByText("Healthy"),
    ).toBeVisible();
    expect(
      within(serviceCard("Express API")).getByText("Healthy"),
    ).toBeVisible();

    const holds = screen.getByRole("region", { name: "Seat holds" });
    expect(within(holds).getByText("40")).toBeInTheDocument();
    expect(within(holds).getByText("17")).toBeInTheDocument();
    expect(within(holds).getByText("5")).toBeInTheDocument();

    // charts need two of the page's own samples
    expect(
      screen.getAllByText(/first point appears after the second sample/),
    ).toHaveLength(2);
  });

  it("API down: an error state, and the API card says Unreachable", async () => {
    mockSystem({ summary: () => fail(500, "INTERNAL_ERROR", "boom") });
    renderApp("/system");

    expect(
      await screen.findByText("We couldn't load the system numbers"),
    ).toBeInTheDocument();
    expect(screen.queryByText("boom")).not.toBeInTheDocument();
    expect(
      within(serviceCard("Express API")).getByText("Unreachable"),
    ).toBeVisible();
  });
});

describe("concurrency demo", () => {
  it("is labelled as a replay of the recorded run and sends no requests", async () => {
    const requests = [];
    const listener = ({ request }) => requests.push(request.url);
    server.events.on("request:start", listener);
    // reduced motion: the replay jumps straight to the result
    window.matchMedia = (query) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    });

    renderApp("/system/demo");

    await screen.findByText("100 of 100"); // lazy chunk

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "1,200 buyers, 100 seats",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Replay of a recorded load test")).toBeVisible();
    expect(screen.getByText("100 of 100")).toBeInTheDocument();
    expect(screen.getByText("1,100")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /load test report/ }),
    ).toHaveAttribute("href", expect.stringContaining("docs/loadtest.md"));

    await userEvent.click(screen.getByRole("button", { name: "Replay" }));
    expect(
      screen.getByText(
        "Replay finished: 100 seats sold, 1,100 rejected, 0 double bookings.",
      ),
    ).toBeInTheDocument();

    server.events.removeListener("request:start", listener);
    expect(requests.filter((url) => url.includes("/api/"))).toEqual([]);
  });
});

describe("how it works", () => {
  it("states the three corrected facts and none of the wrong ones", async () => {
    renderApp("/system/how-it-works");
    await screen.findByText("Lazy hold expiry"); // lazy chunk

    expect(screen.getByText(/one atomic conditional/)).toBeInTheDocument();
    expect(screen.getByText(/Expiry is/)).toHaveTextContent(
      /lazy: every query already counts an expired hold as available/,
    );
    expect(
      screen.getByText("Seat counts are never cached"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/SELECT FOR UPDATE/)).not.toBeInTheDocument();
    expect(screen.queryByText(/swept automatically/)).not.toBeInTheDocument();
  });

  it("the system tabs mark the current view", async () => {
    renderApp("/system/how-it-works");
    await screen.findByText("Lazy hold expiry"); // lazy chunk
    const nav = screen.getByRole("navigation", { name: "System views" });
    expect(
      within(nav).getByRole("link", { name: "How it works" }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      within(nav).getByRole("link", { name: "Dashboard" }),
    ).not.toHaveAttribute("aria-current");
  });
});
