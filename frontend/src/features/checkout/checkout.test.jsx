import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../test/server.js";
import { renderApp } from "../../test/utils.jsx";
import { EVENT_ID, fail, makeEvent, signIn } from "../../test/fixtures.js";
import { getHold, saveHold } from "../../lib/holdStorage.js";

const location = () => screen.getByTestId("location").textContent;
const inSeconds = (s) => new Date(Date.now() + s * 1000).toISOString();

const createSavedHold = (expiresAt = inSeconds(300)) =>
  saveHold(
    { holdId: "h-1", eventId: EVENT_ID, seatIds: [1, 2], expiresAt },
    {
      event: makeEvent(),
      seats: [
        { seat_id: 1, section: "VIP", row: "A", number: 1, price_minor: 50000 },
        { seat_id: 2, section: "VIP", row: "A", number: 2, price_minor: 50000 },
      ],
    },
  );

const pendingOrder = { id: "o-1", status: "pending", hold_id: "h-1" };

describe("checkout", () => {
  it("shows the summary from the saved hold, a test-mode choice and NO card inputs", async () => {
    signIn();
    createSavedHold();
    renderApp("/checkout/h-1");

    expect(
      await screen.findByRole("heading", { name: "Payment" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Test mode")).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: /Test payment: succeeds/ }),
    ).toBeChecked();
    expect(
      screen.getByRole("radio", { name: /Test payment: declined/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText(/card number|cvc|expiry/i),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/EGP\s1,000\.00/)).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent(/0[45]:\d\d/);
  });

  it("a double click on Pay sends ONE request, with the hold's saved key", async () => {
    signIn();
    const saved = createSavedHold();
    const requests = [];
    server.use(
      http.post("*/api/orders", async ({ request }) => {
        requests.push({
          key: request.headers.get("Idempotency-Key"),
          body: await request.json(),
        });
        return HttpResponse.json(
          { status: "success", data: { order: pendingOrder } },
          { status: 202 },
        );
      }),
      http.get("*/api/orders/o-1", () =>
        HttpResponse.json({
          status: "success",
          data: {
            order: {
              ...pendingOrder,
              items: [],
              total_minor: 100000,
              currency: "EGP",
            },
          },
        }),
      ),
    );
    renderApp("/checkout/h-1");

    await userEvent.dblClick(
      await screen.findByRole("button", { name: "Pay now" }),
    );

    await waitFor(() => expect(location()).toBe("/orders/o-1/processing"));
    expect(requests).toHaveLength(1);
    expect(requests[0]).toEqual({
      key: saved.idempotencyKey,
      body: { holdId: "h-1", paymentMethod: "fake_ok" },
    });
    expect(getHold("h-1").orderId).toBe("o-1");
  });

  it("after a network error, 'Try again' sends the SAME key and body, and the choice is locked", async () => {
    signIn();
    const saved = createSavedHold();
    const requests = [];
    let first = true;
    server.use(
      http.post("*/api/orders", async ({ request }) => {
        requests.push({
          key: request.headers.get("Idempotency-Key"),
          body: await request.json(),
        });
        if (first) {
          first = false;
          return HttpResponse.error();
        }
        return HttpResponse.json(
          { status: "success", data: { order: pendingOrder } },
          {
            status: 200,
            headers: { "Idempotent-Replayed": "true" },
          },
        );
      }),
      http.get("*/api/orders/o-1", () =>
        HttpResponse.json({
          status: "success",
          data: {
            order: {
              ...pendingOrder,
              items: [],
              total_minor: 100000,
              currency: "EGP",
            },
          },
        }),
      ),
    );
    renderApp("/checkout/h-1");

    await userEvent.click(
      await screen.findByRole("radio", { name: /declined/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Pay now" }));

    expect(
      await screen.findByText("The payment request did not go through"),
    ).toBeInTheDocument();
    // locked: the same key with another body would be a 422
    expect(screen.getByRole("radio", { name: /succeeds/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /declined/ })).toBeChecked();
    expect(
      screen.queryByRole("button", { name: /Release seats/ }),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(location()).toBe("/orders/o-1/processing"));
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    expect(requests[0]).toEqual({
      key: saved.idempotencyKey,
      body: { holdId: "h-1", paymentMethod: "fake_declined" },
    });
  });

  it("when the countdown reaches zero: 'Your hold expired' and 'Choose seats again'", async () => {
    signIn();
    createSavedHold(inSeconds(1.2));
    renderApp("/checkout/h-1");

    expect(await screen.findByRole("timer")).toBeInTheDocument();
    expect(
      await screen.findByRole(
        "heading",
        { name: "Your hold expired" },
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Choose seats again" }),
    ).toHaveAttribute("href", `/events/${EVENT_ID}/seats`);
  });

  it("409 HOLD_NOT_VALID from the server is also 'Your hold expired'", async () => {
    signIn();
    createSavedHold();
    server.use(
      http.post("*/api/orders", () =>
        fail(409, "HOLD_NOT_VALID", "Hold expired or already used"),
      ),
    );
    renderApp("/checkout/h-1");

    await userEvent.click(
      await screen.findByRole("button", { name: "Pay now" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Your hold expired" }),
    ).toBeInTheDocument();
    expect(screen.getByText("HOLD_NOT_VALID")).toBeInTheDocument();
  });

  it("409 CONFLICT: this hold already has an order, with a link to My orders", async () => {
    signIn();
    createSavedHold();
    server.use(
      http.post("*/api/orders", () =>
        fail(409, "CONFLICT", "Resource already exists"),
      ),
    );
    renderApp("/checkout/h-1");

    await userEvent.click(
      await screen.findByRole("button", { name: "Pay now" }),
    );
    expect(
      await screen.findByText("This hold already has an order"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to My orders" }),
    ).toHaveAttribute("href", "/orders");
    expect(
      screen.queryByRole("button", { name: /Pay now|Try again/ }),
    ).not.toBeInTheDocument();
  });

  it("Release seats asks first, calls DELETE /api/holds/:id, and goes back to the map", async () => {
    signIn();
    createSavedHold();
    let deleted = false;
    server.use(
      http.delete("*/api/holds/h-1", () => {
        deleted = true;
        return HttpResponse.json({
          status: "success",
          data: { holdId: "h-1", releasedSeatIds: [1, 2] },
        });
      }),
      http.get(`*/api/events/${EVENT_ID}`, () =>
        HttpResponse.json({ status: "success", data: makeEvent() }),
      ),
      http.get(`*/api/events/${EVENT_ID}/seats`, () =>
        HttpResponse.json({
          status: "success",
          data: { eventId: EVENT_ID, seats: [] },
        }),
      ),
    );
    renderApp("/checkout/h-1");

    await userEvent.click(
      await screen.findByRole("button", { name: "Release seats" }),
    );
    expect(deleted).toBe(false);
    await userEvent.click(
      screen.getAllByRole("button", { name: "Release seats" }).at(-1),
    );

    await waitFor(() => expect(location()).toBe(`/events/${EVENT_ID}/seats`));
    expect(deleted).toBe(true);
    expect(getHold("h-1")).toBeNull();
  });

  it("an unknown hold (no copy in this tab) explains itself", async () => {
    signIn();
    renderApp("/checkout/nope");
    expect(
      await screen.findByRole("heading", { name: "We can't find this hold" }),
    ).toBeInTheDocument();
  });
});
