import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../test/server.js";
import { renderApp } from "../../test/utils.jsx";
import {
  EVENT_ID,
  fail,
  makeEvent,
  makeSeats,
  mockEvent,
  mockSeats,
  signIn,
} from "../../test/fixtures.js";
import { getHold, loadSelection } from "../../lib/holdStorage.js";

const PATH = `/events/${EVENT_ID}/seats`;
const seatButton = (name) =>
  screen.findByRole("button", { name: new RegExp(`^${name},`) });
// the sidebar button (a copy sits in the small-screen bar)
const holdButton = () =>
  screen.getAllByRole("button", { name: /hold seats|try again in/i })[0];
const location = () => screen.getByTestId("location").textContent;

describe("seat map", () => {
  it("shows real sections, rows in the right order, and labelled seats", async () => {
    mockEvent();
    mockSeats(makeSeats({ 2: "sold", 3: "held" }));
    renderApp(PATH);

    const vip = await screen.findByRole("heading", { name: /^VIP/ });
    expect(vip).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /^Regular/ }),
    ).toBeInTheDocument();
    // status in the NAME, not only the color
    expect(await seatButton("VIP, row A, seat 1")).toHaveAccessibleName(
      /VIP, row A, seat 1, EGP\s500\.00, available/,
    );
    expect(await seatButton("VIP, row A, seat 2")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(await seatButton("VIP, row A, seat 2")).toHaveAccessibleName(
      /sold$/,
    );
    expect(await seatButton("VIP, row A, seat 3")).toHaveAccessibleName(
      /held by someone else$/,
    );
    // rows sorted by length then A-Z: A, B, AA (the API sends A, AA, B)
    const rows = screen
      .getAllByRole("group")
      .map((g) => g.getAttribute("aria-label"))
      .filter((label) => label.startsWith("Regular"));
    expect(rows).toEqual([
      "Regular, row A",
      "Regular, row B",
      "Regular, row AA",
    ]);
  });

  it("keyboard: one Tab stop per section, arrow keys move, Enter chooses; sold seats are reachable but can't be chosen", async () => {
    mockEvent();
    mockSeats(makeSeats({ 1: "sold" }));
    renderApp(PATH);
    const a2 = await seatButton("VIP, row A, seat 2");

    // the first FREE seat is the Tab stop; every other seat is -1
    const vipSeats = [1, 2, 3, 4, 5, 6].map((id) =>
      document.querySelector(`[data-seat-id="${id}"]`),
    );
    expect(vipSeats.map((b) => b.tabIndex)).toEqual([-1, 0, -1, -1, -1, -1]);
    expect(a2).toHaveAccessibleDescription(/arrow keys/);

    a2.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(vipSeats[2]); // A3
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(vipSeats[5]); // B3
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(vipSeats[3]); // B1
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(vipSeats[0]); // A1, sold
    await userEvent.keyboard("{Enter}");
    expect(vipSeats[0]).toHaveAccessibleName(/sold$/); // not chosen
    // the Tab stop follows focus
    expect(vipSeats[0].tabIndex).toBe(0);
    expect(a2.tabIndex).toBe(-1);

    await userEvent.keyboard("{ArrowRight}{Enter}");
    expect(a2).toHaveAttribute("aria-pressed", "true");
  });

  it("409 SEATS_UNAVAILABLE: deselects only the taken seat, says which, keeps the others, refetches", async () => {
    signIn();
    mockEvent();
    let seatCalls = 0;
    let taken = false;
    mockSeats(() => {
      seatCalls += 1;
      return makeSeats(taken ? { 2: "held" } : {});
    });
    server.use(
      http.post(`*/api/events/${EVENT_ID}/holds`, async ({ request }) => {
        expect(await request.json()).toEqual({ seatIds: [1, 2] });
        taken = true;
        return fail(409, "SEATS_UNAVAILABLE", "Some seats are unavailable", {
          unavailableSeatIds: [2],
        });
      }),
    );
    renderApp(PATH);

    await userEvent.click(await seatButton("VIP, row A, seat 1"));
    await userEvent.click(await seatButton("VIP, row A, seat 2"));
    const callsBefore = seatCalls;
    await userEvent.click(holdButton());

    expect(
      await screen.findByText(
        /VIP A2 was just taken by someone else\. Please choose another\./,
      ),
    ).toBeInTheDocument();
    const selection = screen
      .getByRole("heading", { name: "Your selection" })
      .closest("article");
    expect(within(selection).getByText("Row A · Seat 1")).toBeInTheDocument();
    expect(
      within(selection).queryByText("Row A · Seat 2"),
    ).not.toBeInTheDocument();
    expect(await seatButton("VIP, row A, seat 1")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await waitFor(() => expect(seatCalls).toBeGreaterThan(callsBefore));
    expect(await seatButton("VIP, row A, seat 2")).toHaveAccessibleName(
      /held by someone else$/,
    );
  });

  it("429 RATE_LIMITED: a live countdown, button disabled until it ends, no automatic retry", async () => {
    signIn();
    mockEvent();
    mockSeats(makeSeats());
    let posts = 0;
    server.use(
      http.post(`*/api/events/${EVENT_ID}/holds`, () => {
        posts += 1;
        return fail(429, "RATE_LIMITED", "Too many requests, slow down", {
          retryAfterSeconds: 2,
        });
      }),
    );
    renderApp(PATH);

    await userEvent.click(await seatButton("VIP, row A, seat 1"));
    await userEvent.click(holdButton());

    expect(
      await screen.findByText(/You can try again in 2 seconds/),
    ).toBeInTheDocument();
    expect(holdButton()).toBeDisabled();
    expect(holdButton()).toHaveTextContent("Try again in 2s");
    expect(
      await screen.findByText(/try again in 1 seconds/i, {}, { timeout: 2000 }),
    ).toBeInTheDocument();
    await waitFor(() => expect(holdButton()).toBeEnabled(), { timeout: 3000 });
    expect(holdButton()).toHaveTextContent("Hold seats");
    expect(posts).toBe(1);
  });

  it("a hold (201) is saved with its own idempotency key and opens checkout", async () => {
    signIn();
    mockEvent();
    mockSeats(makeSeats());
    const expiresAt = new Date(Date.now() + 300_000).toISOString();
    server.use(
      http.post(`*/api/events/${EVENT_ID}/holds`, () =>
        HttpResponse.json(
          {
            status: "success",
            data: { holdId: "h-1", eventId: EVENT_ID, seatIds: [7], expiresAt },
          },
          { status: 201 },
        ),
      ),
    );
    renderApp(PATH);

    await userEvent.click(await seatButton("Regular, row A, seat 1"));
    await userEvent.click(holdButton());

    await waitFor(() => expect(location()).toBe("/checkout/h-1"));
    const saved = getHold("h-1");
    expect(saved).toMatchObject({
      holdId: "h-1",
      eventId: EVENT_ID,
      seatIds: [7],
      expiresAt,
    });
    expect(saved.idempotencyKey).toBeTruthy();
    expect(saved.seats).toEqual([
      {
        seat_id: 7,
        section: "Regular",
        row: "A",
        number: 1,
        price_minor: 15000,
      },
    ]);
  });

  it("signed out: Hold keeps the selection, goes to sign in, and comes back with it", async () => {
    mockEvent();
    mockSeats(makeSeats());
    renderApp(PATH);

    await userEvent.click(await seatButton("VIP, row B, seat 2"));
    await userEvent.click(
      screen.getAllByRole("button", { name: "Sign in to hold seats" })[0],
    );

    await waitFor(() => expect(location()).toBe("/login"));
    expect(loadSelection(EVENT_ID)).toEqual([5]);
  });

  it("a selected seat that someone else takes is removed, and the user is told", async () => {
    mockEvent();
    let taken = false;
    mockSeats(() => makeSeats(taken ? { 1: "sold" } : {}));
    const { queryClient } = renderApp(PATH);

    await userEvent.click(await seatButton("VIP, row A, seat 1"));
    taken = true;
    await queryClient.invalidateQueries({
      queryKey: ["events", "seats", EVENT_ID],
    });

    expect(
      await screen.findByText(
        /VIP A1 is no longer available and was removed from your selection/,
      ),
    ).toBeInTheDocument();
    expect(loadSelection(EVENT_ID)).toEqual([]);
  });

  it("not on sale yet: says when, and Hold stays disabled", async () => {
    mockEvent(
      makeEvent({
        on_sale_at: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    );
    mockSeats(makeSeats());
    renderApp(PATH);

    expect(
      await screen.findByText(/This event is not on sale yet/),
    ).toBeInTheDocument();
    await userEvent.click(await seatButton("VIP, row A, seat 1"));
    expect(
      screen.getAllByRole("button", { name: "Sign in to hold seats" })[0],
    ).toBeDisabled();
  });

  it("limits the selection to 10 seats", async () => {
    mockEvent();
    const many = Array.from({ length: 12 }, (_, i) => ({
      seat_id: i + 1,
      section: "Floor",
      row: "A",
      number: i + 1,
      price_minor: 100,
      status: "available",
    }));
    mockSeats(many);
    renderApp(PATH);

    for (let n = 1; n <= 11; n += 1) {
      await userEvent.click(await seatButton(`Floor, row A, seat ${n}`));
    }
    expect(
      screen.getByText("You can hold up to 10 seats at a time."),
    ).toBeInTheDocument();
    expect(await seatButton("Floor, row A, seat 11")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(loadSelection(EVENT_ID)).toHaveLength(10);
  });

  it("above 1,000 seats: one section at a time, behind tabs", async () => {
    mockEvent();
    const big = [];
    let id = 1;
    for (const [section, rows] of [
      ["Floor", 30],
      ["Balcony", 30],
    ])
      for (let r = 0; r < rows; r += 1)
        for (let n = 1; n <= 20; n += 1)
          big.push({
            seat_id: id++,
            section,
            row: `R${r}`,
            number: n,
            price_minor: 100,
            status: "available",
          });
    mockSeats(big); // 1,200 seats
    renderApp(PATH);

    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Floor (600)",
      "Balcony (600)",
    ]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getAllByRole("button", { name: /^Floor, row R0, seat 1,/ }),
    ).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: /^Balcony, row R0, seat 1,/ }),
    ).not.toBeInTheDocument();

    await userEvent.click(tabs[1]);
    expect(
      await screen.findByRole("button", { name: /^Balcony, row R0, seat 1,/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Floor, row R0, seat 1,/ }),
    ).not.toBeInTheDocument();
  });
});
