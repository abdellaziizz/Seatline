import Icon from "../../components/Icon.jsx";
import { formatClock } from "../../lib/dates.js";
import { shortId } from "../../lib/ids.js";

// What screen readers hear: only at 2 minutes, 1 minute and expiry. The
// visible clock itself is not a live region (it would talk every second).
const announcement = (secondsLeft) => {
  if (secondsLeft <= 0) return "Your hold expired.";
  if (secondsLeft <= 60) return "1 minute left on your hold.";
  if (secondsLeft <= 120) return "2 minutes left on your hold.";
  return "";
};

export default function HoldTimer({ secondsLeft, holdId, sent }) {
  const low = secondsLeft <= 60;
  return (
    <section
      aria-label="Hold timer"
      className={`flex flex-col justify-between gap-3 rounded border px-5 py-4 sm:flex-row sm:items-center ${
        low && !sent
          ? "border-seat-held bg-seat-held-container text-on-seat-held-container"
          : "border-primary bg-primary-container text-on-primary-container"
      }`}
    >
      <div className="flex items-center gap-3">
        <Icon name={sent ? "hourglass_top" : "timer"} size={22} />
        {sent ? (
          <p className="font-title text-title-md">
            Payment sent. Your seats stay reserved while it is confirmed.
          </p>
        ) : (
          <p className="font-title text-title-md">
            Your seats are held for{" "}
            <span role="timer" className="font-mono text-mono-lg">
              {formatClock(secondsLeft)}
            </span>
          </p>
        )}
      </div>
      <span className="font-mono text-mono-sm" title={holdId}>
        HOLD {shortId(holdId)}
      </span>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {sent ? "" : announcement(secondsLeft)}
      </p>
    </section>
  );
}
