import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, beforeAll } from "vitest";
import { cleanup } from "@testing-library/react";
import { server } from "./server.js";

// Fail loudly on any request a test did not expect.
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.className = "";
});
afterAll(() => server.close());

// jsdom has no matchMedia: default "light, no reduced motion". Tests that
// need the OS in dark mode use mockSystemTheme() from ./utils.jsx; it is
// put back after every test.
const defaultMatchMedia = (query) => ({
  matches: false,
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
});
window.matchMedia = defaultMatchMedia;
afterEach(() => {
  window.matchMedia = defaultMatchMedia;
});

// jsdom has <dialog> but not showModal/close.
if (
  typeof HTMLDialogElement !== "undefined" &&
  !HTMLDialogElement.prototype.showModal
) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
}

// jsdom has no scrolling.
window.scrollTo = () => {};
