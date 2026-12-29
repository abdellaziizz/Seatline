import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../test/server.js";
import { renderApp } from "../../test/utils.jsx";
import { USER, fail, signIn } from "../../test/fixtures.js";
import { isoToLocalInput } from "../../lib/eventForm.js";

const ORGANISER = { ...USER, role: "organiser" };
const location = () => screen.getByTestId("location").textContent;

const myEvent = (over) => ({
  id: "ev-1",
  name: "Cairo Jazz Night",
  description: "Jazz",
  venue_name: "Cairo Opera House",
  currency: "EGP",
  status: "published",
  starts_at: "2027-01-16T18:00:00.000Z",
  on_sale_at: "2027-01-01T08:00:00.000Z",
  seats_total: 140,
  seats_sold: 91,
  seats_held: 7,
  seats_available: 42,
  price_from_minor: 15000,
  paid_orders: 40,
  revenue_minor: 1142000,
  ...over,
});

const mockMine = (events) => {
  let list = events;
  server.use(
    http.get("*/api/events/mine", () =>
      HttpResponse.json({
        status: "success",
        data: {
          events: list,
          pagination: {
            page: 1,
            limit: 10,
            total: list.length,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        },
      }),
    ),
  );
  return { set: (next) => (list = next) };
};

const dialog = () => screen.getByRole("dialog");

describe("organizer dashboard", () => {
  it("shows every status, live seat counts and revenue from paid orders", async () => {
    signIn(ORGANISER);
    mockMine([
      myEvent(),
      myEvent({
        id: "ev-2",
        name: "Draft Show",
        status: "draft",
        seats_sold: 0,
        seats_held: 0,
        seats_available: 50,
        seats_total: 50,
        paid_orders: 0,
        revenue_minor: 0,
      }),
    ]);
    renderApp("/organiser");

    const row = (await screen.findByText("Cairo Jazz Night")).closest("tr");
    expect(within(row).getByText("Published")).toBeInTheDocument();
    expect(
      within(row).getByRole("img", {
        name: "91 sold, 7 held, 42 available, of 140",
      }),
    ).toBeInTheDocument();
    expect(within(row).getByText(/EGP\s11,420\.00/)).toBeInTheDocument();
    expect(within(row).getByText("40 paid orders")).toBeInTheDocument();
    expect(
      within(row).queryByRole("button", { name: /Publish/ }),
    ).not.toBeInTheDocument();
    const draft = screen.getByText("Draft Show").closest("tr");
    expect(within(draft).getByText("Draft")).toBeInTheDocument();
    expect(
      within(draft).getByRole("button", { name: "Publish Draft Show" }),
    ).toBeInTheDocument();
  });

  it("Publish asks first, then PATCHes status=published", async () => {
    signIn(ORGANISER);
    const mine = mockMine([myEvent({ status: "draft" })]);
    let body;
    server.use(
      http.patch("*/api/events/ev-1", async ({ request }) => {
        body = await request.json();
        mine.set([myEvent({ status: "published" })]);
        return HttpResponse.json({
          status: "success",
          data: myEvent({ status: "published" }),
        });
      }),
    );
    renderApp("/organiser");

    await userEvent.click(
      await screen.findByRole("button", { name: "Publish Cairo Jazz Night" }),
    );
    expect(body).toBeUndefined();
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Publish" }),
    );
    await waitFor(() => expect(body).toEqual({ status: "published" }));
    expect(await screen.findByText("Published")).toBeInTheDocument();
  });

  it("Delete with orders (422 BAD_REFERENCE): explains it and offers Cancel event instead", async () => {
    signIn(ORGANISER);
    mockMine([myEvent()]);
    let patched;
    server.use(
      http.delete("*/api/events/ev-1", () =>
        fail(422, "BAD_REFERENCE", "Related resource not found"),
      ),
      http.patch("*/api/events/ev-1", async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json({
          status: "success",
          data: myEvent({ status: "cancelled" }),
        });
      }),
    );
    renderApp("/organiser");

    await userEvent.click(
      await screen.findByRole("button", { name: "Delete Cairo Jazz Night" }),
    );
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Delete event" }),
    );
    expect(
      await within(dialog()).findByRole("heading", {
        name: "This event can't be deleted",
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog()).getByText(/already has orders/),
    ).toBeInTheDocument();
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Cancel event" }),
    );
    await waitFor(() => expect(patched).toEqual({ status: "cancelled" }));
  });

  it("Delete without orders: 204 and the event is gone", async () => {
    signIn(ORGANISER);
    const mine = mockMine([myEvent({ status: "draft", paid_orders: 0 })]);
    server.use(
      http.delete("*/api/events/ev-1", () => {
        mine.set([]);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp("/organiser");

    await userEvent.click(
      await screen.findByRole("button", { name: "Delete Cairo Jazz Night" }),
    );
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Delete event" }),
    );
    expect(
      await screen.findByRole("heading", { name: "No events yet" }),
    ).toBeInTheDocument();
  });
});

describe("create event", () => {
  const typeInto = async (label, text, index = 0) => {
    const input = screen.getAllByLabelText(label)[index];
    await userEvent.clear(input);
    if (text) await userEvent.type(input, text);
  };

  it("validates in the browser first: nothing is sent while the form is wrong", async () => {
    signIn(ORGANISER);
    let posts = 0;
    server.use(
      http.post("*/api/events", () => (posts++, HttpResponse.json({}))),
    );
    renderApp("/organiser/events/new");

    await userEvent.click(
      await screen.findByRole("button", { name: "Create draft" }),
    );
    expect(screen.getByText("Enter the event name.")).toBeInTheDocument();
    expect(
      screen.getByText("Choose when the event starts."),
    ).toBeInTheDocument();
    expect(screen.getByText("Enter a section name.")).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it("live preview counts seats; over 5,000 is refused", async () => {
    signIn(ORGANISER);
    renderApp("/organiser/events/new");
    const preview = await screen.findByRole("complementary", {
      name: "Seat map preview",
    });
    expect(within(preview).getByText("200 seats")).toBeInTheDocument();
    await typeInto("Rows (1–100)", "100");
    await typeInto("Seats per row (1–200)", "60");
    expect(within(preview).getByText("6,000 seats")).toBeInTheDocument();
    expect(
      within(preview).getByText(/over the limit of 5,000/),
    ).toBeInTheDocument();
  });

  it("sends the right body (minor units, ISO dates, sections) and opens the dashboard", async () => {
    signIn(ORGANISER);
    let body;
    server.use(
      http.post("*/api/events", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          {
            status: "success",
            data: { ...myEvent({ status: "draft" }), seatCount: 30 },
          },
          { status: 201 },
        );
      }),
    );
    renderApp("/organiser/events/new");

    await screen.findByLabelText("Event name");
    await typeInto("Event name", "Cairo Jazz Night");
    await typeInto("Venue", "Cairo Opera House");
    const start = new Date(Date.now() + 10 * 86_400_000);
    start.setSeconds(0, 0);
    const sale = new Date(Date.now() + 86_400_000);
    sale.setSeconds(0, 0);
    await userEvent.type(
      screen.getByLabelText("Starts at"),
      isoToLocalInput(start.toISOString()),
    );
    await userEvent.type(
      screen.getByLabelText("Tickets on sale from"),
      isoToLocalInput(sale.toISOString()),
    );
    await typeInto("Section name", "VIP");
    await typeInto("Rows (1–100)", "2");
    await typeInto("Seats per row (1–200)", "5");
    await typeInto("Price (EGP)", "500.50");
    await userEvent.click(screen.getByRole("button", { name: "Add section" }));
    await typeInto("Section name", "Regular", 1);
    await typeInto("Rows (1–100)", "1", 1);
    await typeInto("Seats per row (1–200)", "20", 1);
    await typeInto("Price (EGP)", "150", 1);
    await userEvent.click(screen.getByRole("button", { name: "Create draft" }));

    await waitFor(() => expect(location()).toBe("/organiser"));
    expect(body).toEqual({
      name: "Cairo Jazz Night",
      description: "",
      venueName: "Cairo Opera House",
      currency: "EGP",
      startsAt: start.toISOString(),
      onSaleAt: sale.toISOString(),
      sections: [
        { name: "VIP", rows: 2, seatsPerRow: 5, priceMinor: 50050 },
        { name: "Regular", rows: 1, seatsPerRow: 20, priceMinor: 15000 },
      ],
    });
  });

  it("shows the server's validation message as a form message", async () => {
    signIn(ORGANISER);
    server.use(
      http.post("*/api/events", () =>
        fail(400, "VALIDATION_ERROR", "sections: Section names must be unique"),
      ),
    );
    renderApp("/organiser/events/new");
    await screen.findByLabelText("Event name");
    await typeInto("Event name", "X");
    await typeInto("Venue", "Y");
    await userEvent.type(
      screen.getByLabelText("Starts at"),
      isoToLocalInput(new Date(Date.now() + 9e8).toISOString()),
    );
    await userEvent.type(
      screen.getByLabelText("Tickets on sale from"),
      isoToLocalInput(new Date(Date.now() + 1e8).toISOString()),
    );
    await typeInto("Section name", "A");
    await typeInto("Price (EGP)", "1");
    await userEvent.click(screen.getByRole("button", { name: "Create draft" }));
    expect(
      await screen.findByText("sections: Section names must be unique"),
    ).toBeInTheDocument();
  });
});

describe("edit event", () => {
  const withSections = myEvent({
    sections: [
      {
        name: "VIP",
        rows: 10,
        seats_per_row: 14,
        price_minor: 50000,
        seat_count: 140,
      },
    ],
  });

  it("sections and currency are read-only; only changed fields are PATCHed", async () => {
    signIn(ORGANISER);
    let patch;
    server.use(
      http.get("*/api/events/mine/ev-1", () =>
        HttpResponse.json({ status: "success", data: withSections }),
      ),
      http.patch("*/api/events/ev-1", async ({ request }) => {
        patch = await request.json();
        return HttpResponse.json({
          status: "success",
          data: { ...withSections, name: "New name" },
        });
      }),
    );
    renderApp("/organiser/events/ev-1/edit");

    const name = await screen.findByLabelText("Event name");
    expect(name).toHaveValue("Cairo Jazz Night");
    expect(screen.queryByLabelText("Section name")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Currency")).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Seats and prices can't be changed after an event is created.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("cell", { name: /EGP\s500\.00/ }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Nothing changed.")).toBeInTheDocument();
    expect(patch).toBeUndefined();

    await userEvent.clear(name);
    await userEvent.type(name, "New name");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(location()).toBe("/organiser"));
    expect(patch).toEqual({ name: "New name" });
  });

  it("customers can't open it", async () => {
    signIn();
    renderApp("/organiser/events/new");
    expect(
      await screen.findByRole("heading", { name: "Organizer accounts only" }),
    ).toBeInTheDocument();
  });
});
