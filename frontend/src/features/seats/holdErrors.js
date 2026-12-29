import { formatDateTimeZone, isFuture } from "../../lib/dates.js";
import { joinLabels, seatShortLabel } from "../../lib/seats.js";

// What the user sees for a failed POST /holds (section 5 of the brief).
// Returns { kind, text, unavailableIds? }.
export const describeHoldError = (error, { seatsById, event, keptCount }) => {
  switch (error?.code) {
    case "SEATS_UNAVAILABLE": {
      const ids = error.details?.unavailableSeatIds ?? [];
      const labels = ids
        .map((id) => seatsById.get(id))
        .filter(Boolean)
        .map(seatShortLabel);
      const who = labels.length ? joinLabels(labels) : "A seat you picked";
      const verb = labels.length > 1 ? "were" : "was";
      const rest = keptCount
        ? " None of your seats were held yet; the others are still selected."
        : "";
      return {
        kind: "error",
        unavailableIds: ids,
        text: `${who} ${verb} just taken by someone else. Please choose another.${rest}`,
      };
    }
    case "EVENT_NOT_ON_SALE":
      return {
        kind: "warning",
        text:
          event && isFuture(event.on_sale_at)
            ? `This event is not on sale yet. Tickets go on sale ${formatDateTimeZone(event.on_sale_at)}.`
            : "This event is not on sale.",
      };
    case "RATE_LIMITED":
      return { kind: "rateLimited" };
    case "NOT_FOUND":
      return {
        kind: "error",
        text: "This event is no longer on sale.",
      };
    default:
      // 503 RETRY, network errors, 5xx: the user retries by hand.
      return { kind: "retry", text: error?.message ?? "Please try again." };
  }
};
