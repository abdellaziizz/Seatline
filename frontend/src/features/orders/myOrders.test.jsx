import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../test/server.js";
import { renderApp } from "../../test/utils.jsx";
import { EVENT_ID, signIn } from "../../test/fixtures.js";

const order = (over) => ({
  id: "0190a1b2-0000-7000-8000-0000000abc01",
  event_id: EVENT_ID,
  hold_id: "h",
  status: "paid",
  total_minor: 100000,
  currency: "EGP",
  failure_reason: null,
  created_at: "2026-12-28T18:31:04.000Z",
  updated_at: "2026-12-28T18:31:09.000Z",
  paid_at: "2026-12-28T18:31:08.000Z",
  event: {
    id: EVENT_ID,
    name: "Cairo Jazz Night",
    venue_name: "Cairo Opera House",
    starts_at: "2027-01-16T18:00:00.000Z",
  },
  items: [
    { seat_id: 1, price_minor: 50000, section: "VIP", row: "C", number: 5 },
    { seat_id: 2, price_minor: 50000, section: "VIP", row: "C", number: 6 },
  ],
  tickets: [
    { id: "t1", seat_id: 1, code: "a", section: "VIP", row: "C", number: 5 },
    { id: "t2", seat_id: 2, code: "b", section: "VIP", row: "C", number: 6 },
  ],
  ...over,
});

const ORDERS = [
  order(),
  order({
    id: "0190a1b2-0000-7000-8000-0000000abc02",
    status: "pending",
    paid_at: null,
    tickets: [],
  }),
  order({
    id: "0190a1b2-0000-7000-8000-0000000abc03",
    status: "failed",
    failure_reason: "payment_declined",
    paid_at: null,
    tickets: [],
    total_minor: 15000,
    items: [
      {
        seat_id: 9,
        price_minor: 15000,
        section: "Regular",
        row: "E",
        number: 9,
      },
    ],
  }),
];

const mockOrders = (orders, pagination = {}) => {
  const urls = [];
  server.use(
    http.get("*/api/orders", ({ request }) => {
      urls.push(new URL(request.url).search);
      return HttpResponse.json({
        status: "success",
        data: {
          orders,
          pagination: {
            page: 1,
            limit: 10,
            total: orders.length,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
            ...pagination,
          },
        },
      });
    }),
  );
  return urls;
};

describe("my orders", () => {
  it("lists orders newest first with status, total and seats; asks for limit=10", async () => {
    signIn();
    const urls = mockOrders(ORDERS);
    renderApp("/orders");

    const list = await screen.findByRole("list", { name: "Order history" });
    const rows = [...list.children]; // the timelines have their own <li>s
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText("Confirmed")).toBeInTheDocument();
    expect(within(rows[0]).getByText("VIP C5, C6")).toBeInTheDocument();
    expect(within(rows[0]).getByText(/EGP\s1,000\.00/)).toBeInTheDocument();
    expect(within(rows[1]).getByText("Pending")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Payment failed")).toBeInTheDocument();
    expect(urls[0]).toBe("?page=1&limit=10");
  });

  it("timeline uses only real fields: created_at, paid_at, status, failure_reason (no card brand)", async () => {
    signIn();
    mockOrders(ORDERS);
    renderApp("/orders");

    const list = await screen.findByRole("list", { name: "Order history" });
    const [paid, , failed] = [...list.children];
    // the newest one is open
    expect(
      within(paid).getAllByRole("button", { expanded: true })[0],
    ).toBeInTheDocument();
    expect(
      within(paid).getByText("Payment started for VIP C5, C6"),
    ).toBeInTheDocument();
    expect(
      within(paid).getByText("Payment confirmed, 2 QR tickets issued"),
    ).toBeInTheDocument();
    expect(
      within(paid)
        .getAllByRole("time")
        .map((t) => t.getAttribute("datetime")),
    ).toEqual(["2026-12-28T18:31:04.000Z", "2026-12-28T18:31:08.000Z"]);
    expect(
      within(paid).getByRole("link", { name: "View QR tickets" }),
    ).toHaveAttribute("href", "/orders/0190a1b2-0000-7000-8000-0000000abc01");
    expect(screen.queryByText(/visa|mastercard|••••/i)).not.toBeInTheDocument();

    await userEvent.click(
      within(failed).getByRole("button", { expanded: false }),
    );
    expect(
      within(failed).getByText("Payment declined, your seats were released"),
    ).toBeVisible();
    expect(
      within(failed).getByRole("link", { name: "Choose seats again" }),
    ).toHaveAttribute("href", `/events/${EVENT_ID}/seats`);
  });

  it("empty: a clear message and a way to buy", async () => {
    signIn();
    renderApp("/orders");
    expect(
      await screen.findByRole("heading", { name: "No orders yet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Browse events" }),
    ).toBeInTheDocument();
  });
});
