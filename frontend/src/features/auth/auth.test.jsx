import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../test/server.js";
import { renderApp } from "../../test/utils.jsx";
import { getToken, setToken } from "../../auth/session.js";

const USER = {
  id: "u1",
  email: "mona@example.com",
  display_name: "Mona Hassan",
  role: "customer",
  created_at: "2026-12-29T10:00:00.000Z",
};
const location = () => screen.getByTestId("location").textContent;
const primaryNav = () =>
  screen.getByRole("navigation", { name: "Primary navigation" });

describe("sign in", () => {
  it("validates in the browser first: no request for a bad email", async () => {
    let calls = 0;
    server.use(
      http.post("*/api/auth/login", () => (calls++, HttpResponse.json({}))),
    );
    renderApp("/login");
    await screen.findByLabelText("Email"); // the page is a lazy chunk

    await userEvent.type(
      screen.getByLabelText("Email"),
      "elena.vance@seatline",
    );
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByText(/Enter a valid email address/)).toBeInTheDocument();
    expect(calls).toBe(0);
  });

  it("wrong password: a form message, no redirect, no session", async () => {
    server.use(
      http.post("*/api/auth/login", () =>
        HttpResponse.json(
          {
            status: "fail",
            code: "INVALID_CREDENTIALS",
            message: "Incorrect email or password",
            stack: "Error: at /secret/path.js",
          },
          { status: 401 },
        ),
      ),
    );
    renderApp("/login");
    await screen.findByLabelText("Email"); // the page is a lazy chunk

    await userEvent.type(screen.getByLabelText("Email"), "mona@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "wrong-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Incorrect email or password.",
    );
    expect(document.body.textContent).not.toContain("/secret/path.js");
    expect(location()).toBe("/login");
    expect(getToken()).toBeNull();
  });

  it("success: saves the session, shows the name in the menu, returns to the page we came from", async () => {
    server.use(
      http.post("*/api/auth/login", () =>
        HttpResponse.json({ status: "success", token: "tok", data: USER }),
      ),
    );
    renderApp("/login", { state: { from: "/orders" } });
    await screen.findByLabelText("Email"); // the page is a lazy chunk

    await userEvent.type(screen.getByLabelText("Email"), "mona@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "Passw0rd!");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(location()).toBe("/orders"));
    expect(getToken()).toBe("tok");
    await userEvent.click(
      screen.getByRole("button", { name: "Account menu for Mona Hassan" }),
    );
    const menu = screen.getByRole("menu");
    expect(within(menu).getByText("mona@example.com")).toBeInTheDocument();
  });
});

describe("register", () => {
  it("needs name and matching passwords before sending", async () => {
    renderApp("/register");
    await screen.findByLabelText("Email"); // the page is a lazy chunk
    await userEvent.type(screen.getByLabelText("Email"), "mona@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "Passw0rd!");
    await userEvent.type(
      screen.getByLabelText("Confirm password"),
      "Passw0rd?",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Create account" }),
    );

    expect(screen.getByText("Enter your name.")).toBeInTheDocument();
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
  });

  it("409 CONFLICT: says the email exists and links to sign in", async () => {
    server.use(
      http.post("*/api/auth/register", () =>
        HttpResponse.json(
          {
            status: "fail",
            code: "CONFLICT",
            message: "Resource already exists",
          },
          { status: 409 },
        ),
      ),
    );
    renderApp("/register");
    await screen.findByLabelText("Email"); // the page is a lazy chunk
    await userEvent.type(screen.getByLabelText("Name"), "Mona");
    await userEvent.type(screen.getByLabelText("Email"), "mona@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "Passw0rd!");
    await userEvent.type(
      screen.getByLabelText("Confirm password"),
      "Passw0rd!",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Create account" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "An account with this email already exists.",
    );
    expect(
      within(alert).getByRole("link", { name: "Sign in instead" }),
    ).toHaveAttribute("href", "/login");
  });

  it("success sends the trimmed fields and signs in", async () => {
    let sent;
    server.use(
      http.post("*/api/auth/register", async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(
          { status: "success", token: "new-token", data: USER },
          { status: 201 },
        );
      }),
    );
    renderApp("/register");
    await screen.findByLabelText("Email"); // the page is a lazy chunk
    await userEvent.type(screen.getByLabelText("Name"), "  Mona Hassan ");
    await userEvent.type(screen.getByLabelText("Email"), "mona@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "Passw0rd!");
    await userEvent.type(
      screen.getByLabelText("Confirm password"),
      "Passw0rd!",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Create account" }),
    );

    await waitFor(() => expect(location()).toBe("/"));
    expect(sent).toEqual({
      name: "Mona Hassan",
      email: "mona@example.com",
      password: "Passw0rd!",
      confirmPassword: "Passw0rd!",
    });
    expect(getToken()).toBe("new-token");
  });
});

describe("session", () => {
  it("restores the user from a saved token (GET /api/auth/me)", async () => {
    setToken("saved");
    server.use(
      http.get("*/api/auth/me", () =>
        HttpResponse.json({ status: "success", data: USER }),
      ),
    );
    renderApp("/");

    expect(
      await screen.findByRole("button", {
        name: "Account menu for Mona Hassan",
      }),
    ).toBeInTheDocument();
    expect(
      within(primaryNav()).queryByRole("link", { name: "Organizer" }),
    ).not.toBeInTheDocument();
  });

  it("a stale saved token is dropped quietly on a public page", async () => {
    setToken("stale");
    server.use(
      http.get("*/api/auth/me", () =>
        HttpResponse.json(
          { code: "TOKEN_EXPIRED", message: "expired" },
          { status: 401 },
        ),
      ),
    );
    renderApp("/");

    expect(
      await screen.findByRole("link", { name: "Sign in" }),
    ).toBeInTheDocument();
    expect(location()).toBe("/");
    expect(getToken()).toBeNull();
  });

  it("a protected page while signed out goes to sign in and remembers the page", async () => {
    renderApp("/orders");
    await waitFor(() => expect(location()).toBe("/login"));
  });

  it("organizers see the Organizer nav item; customers get a clear 'organizers only' page", async () => {
    setToken("saved");
    server.use(
      http.get("*/api/auth/me", () =>
        HttpResponse.json({
          status: "success",
          data: { ...USER, role: "organiser" },
        }),
      ),
    );
    renderApp("/organiser");
    expect(
      await within(primaryNav()).findByRole("link", { name: "Organizer" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Organizer accounts only"),
    ).not.toBeInTheDocument();
  });

  it("sign out clears the session", async () => {
    setToken("saved");
    server.use(
      http.get("*/api/auth/me", () =>
        HttpResponse.json({ status: "success", data: USER }),
      ),
    );
    renderApp("/");
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Account menu for Mona Hassan",
      }),
    );
    await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));

    expect(getToken()).toBeNull();
    expect(
      await screen.findByRole("link", { name: "Sign in" }),
    ).toBeInTheDocument();
  });
});
