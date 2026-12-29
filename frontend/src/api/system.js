import { get, request } from "./client.js";

export const SYSTEM_POLL_MS = 5000;

export const systemKeys = {
  summary: ["system", "summary"],
  health: ["system", "health"],
};

// Safe totals since the API process started (decision 46). Never cached.
export const getSummary = () => get("/api/system/summary");

// 200 = all services ok; 503 = at least one is down. Both bodies have
// services: { postgres: "ok" | "unreachable", redis: ... }.
export const getHealth = async () => {
  const { body, status } = await request("/health", { allowStatus: [503] });
  return { healthy: status === 200, services: body?.services ?? {} };
};
