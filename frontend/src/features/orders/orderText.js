import { joinLabels } from "../../lib/seats.js";

// order.failure_reason -> what the user reads (section 5 of the brief).
export const FAILURE_TEXT = {
  payment_declined: "Payment declined, your seats were released",
  payment_timeout: "The payment took too long, your seats were released",
  seats_lost: "Your payment arrived too late and was refunded",
};

export const failureText = (reason) =>
  FAILURE_TEXT[reason] ?? "The payment did not go through";

// "VIP C5, C6 and Regular A1": seats grouped by section, in seat order.
export const seatsSummary = (items = []) => {
  const bySection = new Map();
  for (const item of [...items].sort((a, b) => a.seat_id - b.seat_id)) {
    if (!bySection.has(item.section)) bySection.set(item.section, []);
    bySection.get(item.section).push(`${item.row}${item.number}`);
  }
  return joinLabels(
    [...bySection.entries()].map(
      ([section, seats]) => `${section} ${seats.join(", ")}`,
    ),
  );
};
