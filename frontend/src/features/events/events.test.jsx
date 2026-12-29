import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../test/server.js";
import { renderApp } from "../../test/utils.jsx";
import {
  EVENT_ID,
  makeEvent,
  makeSeats,
  mockEvent,
  mockSeats,
} from "../../test/fixtures.js";

const listOf = (events, pagination) =>
  HttpResponse.json({ status: "success", data: { events, pagination } });

describe("events list", () => {
  it("asks for limit=12, shows From price and 'On sale from' for future sales, and pages", async () => {
    const urls = [];
    server.use(
      http.get("*/api/events", ({ request }) => {
        const url = new URL(request.url);
        urls.push(url.search);
        const page = Number(url.searchParams.get("page"));
        return listOf(
          page === 1
            ? [
                makeEvent(),
                makeEvent({
                  id: "e2",
                  name: "Future Show",
                  price_from_minor: 9900,
                  on_sale_at: new Date(Date.now() + 86_400_000).toISOString(),
                }),
              ]
            : [makeEvent({ id: "e3", name: "Page Two Show" })],
          {
            page,
            limit: 12,
            total: 13,
            totalPages: 2,
            hasNextPage: page === 1,
            hasPreviousPage: page === 2,
          },
        );
      }),
    );
    renderApp("/");

    const jazz = await screen.findByRole("link", { name: /Cairo Jazz Night/ });
    expect(jazz).toHaveAttribute("href", `/events/${EVENT_ID}`);
    expect(within(jazz).getByText(/From EGP\s150\.00/)).toBeInTheDocument();
    const future = screen.getByRole("link", { name: /Future Show/ });
    expect(within(future).getByText(/On sale from/)).toBeInTheDocument();
    expect(screen.queryByText(/seats left/)).not.toBeInTheDocument();
    expect(urls[0]).toBe("?page=1&limit=12");

    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      await screen.findByRole("link", { name: /Page Two Show/ }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("location").textContent).toBe("/?page=2");
  });

  it("empty: a clear message", async () => {
    renderApp("/");
    expect(
      await screen.findByRole("heading", { name: "No events on sale yet" }),
    ).toBeInTheDocument();
  });
});

describe("event details", () => {
  it("one price tier per section, seats left from the seat map", async () => {
    mockEvent();
    mockSeats(makeSeats({ 1: "sold", 2: "held" }));
    renderApp(`/events/${EVENT_ID}`);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Cairo Jazz Night",
      }),
    ).toBeInTheDocument();
    const vip = (await screen.findByRole("heading", { name: "VIP" })).closest(
      "article",
    );
    expect(within(vip).getByText(/EGP\s500\.00/)).toBeInTheDocument();
    expect(within(vip).getByText("4 seats left")).toBeInTheDocument();
    expect(within(vip).getByText("Rows A–B · 6 seats")).toBeInTheDocument();
    const regular = screen
      .getByRole("heading", { name: "Regular" })
      .closest("article");
    expect(
      within(regular).getByText("Rows A–AA · 6 seats"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Choose seats" })).toHaveAttribute(
      "href",
      `/events/${EVENT_ID}/seats`,
    );
  });

  it("sold out: Choose seats is disabled", async () => {
    mockEvent();
    const all = Object.fromEntries(makeSeats().map((s) => [s.seat_id, "sold"]));
    mockSeats(makeSeats(all));
    renderApp(`/events/${EVENT_ID}`);

    expect((await screen.findAllByText("Sold out")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Choose seats" })).toBeDisabled();
    expect(screen.getByText("Every seat is sold.")).toBeInTheDocument();
  });

  it("not public (404): event not found", async () => {
    server.use(
      http.get(`*/api/events/${EVENT_ID}`, () =>
        HttpResponse.json(
          { status: "fail", code: "NOT_FOUND", message: "Event not found" },
          { status: 404 },
        ),
      ),
    );
    renderApp(`/events/${EVENT_ID}`);
    expect(
      await screen.findByRole("heading", { name: "Event not found" }),
    ).toBeInTheDocument();
  });
});
