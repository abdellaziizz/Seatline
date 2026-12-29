import { useEffect, useState } from "react";

const secondsUntil = (expiresAt) => {
  const target = expiresAt ? new Date(expiresAt).getTime() : NaN;
  return Number.isFinite(target)
    ? Math.max(0, Math.ceil((target - Date.now()) / 1000))
    : 0;
};

// Seconds left until `expiresAt` (an ISO string from the API). The length of
// a hold is NEVER hard-coded: it always comes from the server's expiresAt.
export default function useCountdown(expiresAt) {
  const [state, setState] = useState(() => ({
    expiresAt,
    secondsLeft: secondsUntil(expiresAt),
  }));

  // A new expiresAt -> recompute right away (adjusting a component's own
  // state during render is allowed, and avoids one stale frame).
  let { secondsLeft } = state;
  if (state.expiresAt !== expiresAt) {
    secondsLeft = secondsUntil(expiresAt);
    setState({ expiresAt, secondsLeft });
  }

  const running = secondsLeft > 0;
  useEffect(() => {
    if (!running) return undefined;
    const id = window.setInterval(() => {
      setState({ expiresAt, secondsLeft: secondsUntil(expiresAt) });
    }, 250);
    return () => window.clearInterval(id);
  }, [running, expiresAt]);

  return secondsLeft;
}
