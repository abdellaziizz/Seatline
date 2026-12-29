import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { QueryClient } from "@tanstack/react-query";
import { vi } from "vitest";
import Providers from "../Providers.jsx";
import App from "../App.jsx";

export const testQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });

// Shows where the router is, so tests can assert redirects.
function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location">{`${location.pathname}${location.search}`}</output>
  );
}

// Render the REAL app at a URL (with all providers).
export function renderApp(path = "/", { state } = {}) {
  const queryClient = testQueryClient();
  const utils = render(
    <MemoryRouter initialEntries={[{ pathname: path, state }]}>
      <Providers queryClient={queryClient}>
        <App />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </Providers>
    </MemoryRouter>,
  );
  return { ...utils, queryClient };
}

// A controllable OS theme: returns { setDark(bool) } to fire "change".
export function mockSystemTheme(initialDark) {
  let dark = initialDark;
  const listeners = new Set();
  window.matchMedia = vi.fn((query) => ({
    get matches() {
      return query.includes("dark") ? dark : false;
    },
    media: query,
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  }));
  return {
    setDark(next) {
      dark = next;
      listeners.forEach((listener) => listener({ matches: next }));
    },
  };
}
