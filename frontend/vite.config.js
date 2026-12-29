import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// ONE origin: the browser only talks to the Vite dev server, which forwards
// /api and /health to the Express API. The backend has no CORS on purpose
// (in production a reverse proxy does the same forwarding).
// SEATLINE_API_URL points it at another API (e.g. a throwaway test stack).
const API = process.env.SEATLINE_API_URL ?? "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: API, changeOrigin: false },
      "/health": { target: API, changeOrigin: false },
    },
  },
  preview: {
    proxy: {
      "/api": { target: API },
      "/health": { target: API },
    },
  },
  test: {
    environment: "jsdom",
    globals: false,
    setupFiles: ["./src/test/setup.js"],
    css: false,
    restoreMocks: true,
  },
});
