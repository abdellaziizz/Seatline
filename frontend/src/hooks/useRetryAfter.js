import { useCallback, useEffect, useRef, useState } from "react";

// A 429 countdown: start(retryAfterSeconds) and the button stays disabled
// until secondsLeft is back to 0. Nothing is retried automatically.
export default function useRetryAfter() {
  const [secondsLeft, setSecondsLeft] = useState(0);
  const deadline = useRef(0);
  const active = secondsLeft > 0;

  useEffect(() => {
    if (!active) return undefined;
    const id = window.setInterval(() => {
      setSecondsLeft(
        Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000)),
      );
    }, 250);
    return () => window.clearInterval(id);
  }, [active]);

  const start = useCallback((seconds) => {
    const safe = Math.max(1, Math.ceil(Number(seconds) || 1));
    deadline.current = Date.now() + safe * 1000;
    setSecondsLeft(safe);
  }, []);

  return { secondsLeft, start };
}
