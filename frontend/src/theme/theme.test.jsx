import { describe, expect, it } from "vitest";
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockSystemTheme, renderApp } from "../test/utils.jsx";
import { THEME_KEY } from "./themeStorage.js";

const isDark = () => document.documentElement.classList.contains("dark");
const metaColor = () =>
  document.querySelector('meta[name="theme-color"]')?.getAttribute("content");

describe("theme toggle", () => {
  it("first visit follows the system and KEEPS following it until a click", async () => {
    const system = mockSystemTheme(true);
    renderApp("/login");

    expect(isDark()).toBe(true);
    expect(
      screen.getByRole("button", { name: "Switch to light theme" }),
    ).toBeInTheDocument();

    act(() => system.setDark(false));
    expect(isDark()).toBe(false);
    expect(
      screen.getByRole("button", { name: "Switch to dark theme" }),
    ).toBeInTheDocument();
    expect(localStorage.getItem(THEME_KEY)).toBeNull(); // nothing saved yet
  });

  it("a click switches, saves the choice, and the system no longer wins", async () => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.append(meta);
    const system = mockSystemTheme(false);
    renderApp("/login");

    await userEvent.click(
      screen.getByRole("button", { name: "Switch to dark theme" }),
    );

    expect(isDark()).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(metaColor()).toBe("#1E1D1B");
    expect(
      screen.getByRole("button", { name: "Switch to light theme" }),
    ).toBeInTheDocument();

    act(() => system.setDark(false)); // OS changes: the saved choice stays
    expect(isDark()).toBe(true);
    meta.remove();
  });

  it("restores a saved choice over the system preference", () => {
    localStorage.setItem(THEME_KEY, "light");
    mockSystemTheme(true);
    renderApp("/login");

    expect(isDark()).toBe(false);
    expect(
      screen.getByRole("button", { name: "Switch to dark theme" }),
    ).toBeInTheDocument();
  });

  it("is on the sign-in page too (every page)", () => {
    renderApp("/register");
    expect(
      screen.getByRole("button", { name: /Switch to (dark|light) theme/ }),
    ).toBeInTheDocument();
  });
});
