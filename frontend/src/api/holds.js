import { request } from "./client.js";

// 201 { holdId, eventId, seatIds, expiresAt }
export const createHold = async ({ eventId, seatIds }) =>
  (
    await request(`/api/events/${encodeURIComponent(eventId)}/holds`, {
      method: "POST",
      body: { seatIds },
    })
  ).data;

// 200 { holdId, releasedSeatIds }
export const releaseHold = async (holdId) =>
  (
    await request(`/api/holds/${encodeURIComponent(holdId)}`, {
      method: "DELETE",
    })
  ).data;
