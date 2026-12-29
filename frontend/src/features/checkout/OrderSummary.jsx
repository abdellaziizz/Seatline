import Card from "../../components/Card.jsx";
import { formatDateTimeZone } from "../../lib/dates.js";
import { formatMoney, sumMinor } from "../../lib/money.js";

// Seats and total of a hold, from the copy saved when it was created.
export default function OrderSummary({ event, seats }) {
  const total = sumMinor(seats.map((seat) => seat.price_minor));
  return (
    <Card as="article" className="flex flex-col gap-5 p-6">
      <header className="flex flex-col gap-1 border-b border-outline-variant pb-4">
        <span className="font-label text-label-sm text-on-surface-variant">
          Order summary
        </span>
        <h2 className="font-headline text-headline-md text-on-surface">
          {event.name}
        </h2>
        <p className="font-body text-body-sm text-on-surface-variant">
          {formatDateTimeZone(event.starts_at)} · {event.venue_name}
        </p>
      </header>
      <ul className="flex flex-col gap-3">
        {seats.map((seat) => (
          <li
            key={seat.seat_id}
            className="flex items-center justify-between gap-2"
          >
            <div className="flex flex-col">
              <span className="font-label text-label-lg text-on-surface">
                {seat.section} · {seat.row}
                {seat.number}
              </span>
              <span className="font-body text-body-sm text-on-surface-variant">
                Row {seat.row}, Seat {seat.number}
              </span>
            </div>
            <span className="font-mono text-mono-md text-on-surface">
              {formatMoney(seat.price_minor, event.currency)}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between border-t border-outline-variant pt-4">
        <span className="font-title text-title-md text-on-surface">
          Total due
        </span>
        <span className="font-mono text-mono-lg text-on-surface">
          {formatMoney(total, event.currency)}
        </span>
      </div>
    </Card>
  );
}
