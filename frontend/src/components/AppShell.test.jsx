import { describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../test/utils.jsx";

describe("app shell", () => {
  it("a new page scrolls to the top and moves focus to the content", async () => {
    const scrollTo = vi.spyOn(window, "scrollTo");
    renderApp("/system/how-it-works");
    await screen.findByText("Lazy hold expiry");
    // opening the app is not a navigation: focus stays where the browser put it
    expect(document.activeElement).toBe(document.body);
    expect(scrollTo).not.toHaveBeenCalled();

    const primary = screen.getByRole("navigation", {
      name: "Primary navigation",
    });
    await userEvent.click(
      within(primary).getByRole("link", { name: "Events" }),
    );

    await waitFor(() =>
      expect(document.activeElement).toBe(document.getElementById("main")),
    );
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("the first Tab stop is 'Skip to content'", async () => {
    renderApp("/system/how-it-works");
    await screen.findByText("Lazy hold expiry");
    await userEvent.tab();
    expect(document.activeElement).toHaveTextContent("Skip to content");
  });
});
