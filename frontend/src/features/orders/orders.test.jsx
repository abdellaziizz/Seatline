import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { server } from "../../test/server.js";
import { renderApp } from "../../test/utils.jsx";
import { EVENT_ID, signIn } from "../../test/fixtures.js";
import { getHold, saveHold } from "../../lib/holdStorage.js";

const location = () => screen.getByTestId("location").textContent;

const baseOrder = {
  id: "0190a1b2-0000-7000-8000-0000000abc01",
  event_id: EVENT_ID,
  hold_id: "h-1",
  status: "pending",
  total_minor: 100000,
  currency: "EGP",
  failure_reason: null,
  created_at: "2026-12-29T10:00:00.000Z",
  paid_at: null,
  event: {
    id: EVENT_ID,
    name: "Cairo Jazz Night",
    venue_name: "Cairo Opera House",
    starts_at: "2027-01-16T18:00:00.000Z",
  },
  items: [
    { seat_id: 1, price_minor: 50000, section: "VIP", row: "A", number: 1 },
    { seat_id: 2, price_minor: 50000, section: "VIP", row: "A", number: 2 },
  ],
  tickets: [],
};
const paidOrder = {
  ...baseOrder,
  status: "paid",
  paid_at: "2026-12-29T10:00:05.000Z",
  tickets: [
    {
      id: "t1",
      seat_id: 1,
      code: "a1b2c3d4e5f6",
      section: "VIP",
      row: "A",
      number: 1,
    },
    {
      id: "t2",
      seat_id: 2,
      code: "f6e5d4c3b2a1",
      section: "VIP",
      row: "A",
      number: 2,
    },
  ],
};

// Answers in order: pending..., then the last one forever.
const sequence = (...orders) => {
  let i = 0;
  server.use(
    http.get(`*/api/orders/${baseOrder.id}`, () => {
      const order = orders[Math.min(i, orders.length - 1)];
      i += 1;
      return HttpResponse.json({ status: "success", data: { order } });
    }),
  );
  return () => i;
};

describe("payment processing", () => {
  it("pending -> paid: polls, then shows the confirmation with one QR per ticket", async () => {
    signIn();
    saveHold(
      {
        holdId: "h-1",
        eventId: EVENT_ID,
        seatIds: [1, 2],
        expiresAt: new Date().toISOString(),
      },
      { event: {}, seats: [] },
    );
    const calls = sequence(baseOrder, paidOrder);
    renderApp(`/orders/${baseOrder.id}/processing`);

    expect(
      await screen.findByRole("heading", {
        name: "Waiting for confirmation from the payment provider",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("VIP A1, A2")).toBeInTheDocument();
    expect(screen.getByText(/EGP\s1,000\.00/)).toBeInTheDocument();

    expect(
      await screen.findByRole(
        "heading",
        { name: "Your seats are confirmed" },
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
    expect(location()).toBe(`/orders/${baseOrder.id}`);
    expect(calls()).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByRole("img", { name: "QR code for ticket VIP A1" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "QR code for ticket VIP A2" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/sent to/i)).not.toBeInTheDocument();
    // the browser copy of the hold is no longer needed
    await waitFor(() => expect(getHold("h-1")).toBeNull());
  });

  it("pending -> failed (declined): the reason, and 'Choose seats again'", async () => {
    signIn();
    sequence(baseOrder, {
      ...baseOrder,
      status: "failed",
      failure_reason: "payment_declined",
    });
    renderApp(`/orders/${baseOrder.id}/processing`);

    expect(
      await screen.findByRole(
        "heading",
        { name: "Payment declined, your seats were released" },
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Choose seats again" }),
    ).toHaveAttribute("href", `/events/${EVENT_ID}/seats`);
  });

  it.each([
    ["payment_timeout", "The payment took too long, your seats were released"],
    ["seats_lost", "Your payment arrived too late and was refunded"],
  ])("failed with %s", async (reason, text) => {
    signIn();
    sequence({ ...baseOrder, status: "failed", failure_reason: reason });
    renderApp(`/orders/${baseOrder.id}`);
    expect(
      await screen.findByRole("heading", { name: text }),
    ).toBeInTheDocument();
  });

  it("a pending order page links to the live status", async () => {
    signIn();
    sequence(baseOrder);
    renderApp(`/orders/${baseOrder.id}`);
    expect(
      await screen.findByRole("link", { name: "Follow the payment" }),
    ).toHaveAttribute("href", `/orders/${baseOrder.id}/processing`);
  });

  it("404: order not found", async () => {
    signIn();
    server.use(
      http.get(`*/api/orders/${baseOrder.id}`, () =>
        HttpResponse.json(
          {
            status: "fail",
            code: "ORDER_NOT_FOUND",
            message: "Order not found",
          },
          { status: 404 },
        ),
      ),
    );
    renderApp(`/orders/${baseOrder.id}/processing`);
    expect(
      await screen.findByRole("heading", { name: "Order not found" }),
    ).toBeInTheDocument();
  });
});
