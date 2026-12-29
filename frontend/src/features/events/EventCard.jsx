import { Link } from "react-router";
import Badge from "../../components/Badge.jsx";
import { formatEventDate } from "../../lib/dates.js";
import { formatMoney } from "../../lib/money.js";
import { eventImage } from "../../lib/eventImage.js";
import { saleState } from "./saleState.js";

export default function EventCard({ event }) {
  const sale = saleState(event);
  return (
    <Link
      to={`/events/${event.id}`}
      className="flex h-full flex-col overflow-hidden rounded border border-outline-variant bg-surface-card text-on-surface-card transition-colors duration-state-change ease-state-change hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="aspect-[16/9] w-full overflow-hidden bg-surface-muted">
        <img
          src={eventImage(event.id)}
          alt=""
          loading="lazy"
          decoding="async"
          className={`h-full w-full object-cover ${sale === "ended" ? "grayscale" : ""}`}
        />
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-mono-sm uppercase text-on-surface-variant">
            {formatEventDate(event.starts_at)}
          </span>
          <h2 className="font-title text-title-md text-on-surface">
            {event.name}
          </h2>
          <p className="font-body text-body-sm text-on-surface-variant">
            {event.venue_name}
          </p>
        </div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant pt-3">
          <span className="font-mono text-mono-md text-on-surface">
            {event.price_from_minor != null
              ? `From ${formatMoney(event.price_from_minor, event.currency)}`
              : ""}
          </span>
          {sale === "upcoming" && (
            <Badge tone="held" icon="schedule" mono>
              On sale from {formatEventDate(event.on_sale_at)}
            </Badge>
          )}
          {sale === "onSale" && (
            <Badge tone="primary" icon="check_circle" mono>
              On sale
            </Badge>
          )}
          {sale === "ended" && (
            <Badge tone="sold" icon="block" mono>
              Sales ended
            </Badge>
          )}
        </div>
      </div>
    </Link>
  );
}
