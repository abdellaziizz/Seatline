import { isFuture } from "../../lib/dates.js";

// Same rule as the backend's hold check: on sale when on_sale_at <= now and
// the event has not started yet.
export const saleState = (event, now = Date.now()) => {
  if (!event) return "unknown";
  if (isFuture(event.on_sale_at, now)) return "upcoming";
  if (!isFuture(event.starts_at, now)) return "ended";
  return "onSale";
};
