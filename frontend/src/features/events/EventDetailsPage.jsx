import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { eventKeys, getEvent, getSeats } from "../../api/events.js";
import usePageTitle from "../../hooks/usePageTitle.js";
import Icon from "../../components/Icon.jsx";
import Badge from "../../components/Badge.jsx";
import Card from "../../components/Card.jsx";
import Button, { ButtonLink } from "../../components/Button.jsx";
import Skeleton, { PageSkeleton } from "../../components/Skeleton.jsx";
import { formatDateTimeZone } from "../../lib/dates.js";
import { formatMoney } from "../../lib/money.js";
import { countAvailable, groupSeats } from "../../lib/seats.js";
import { eventImage } from "../../lib/eventImage.js";
import SeatLegend from "../seats/SeatLegend.jsx";
import EventLoadError from "./EventNotFound.jsx";
import { saleState } from "./saleState.js";

const seatsLeftText = (n) => (n === 1 ? "1 seat left" : `${n} seats left`);

const priceText = (section, currency) =>
  section.priceMin === section.priceMax
    ? formatMoney(section.priceMin, currency)
    : `${formatMoney(section.priceMin, currency)}–${formatMoney(section.priceMax, currency)}`;

function InfoTile({ icon, label, children }) {
  return (
    <div className="flex items-start gap-3 rounded border border-outline-variant bg-surface-card p-4">
      <Icon name={icon} className="mt-0.5 text-primary" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-label text-label-sm text-on-surface-variant">
          {label}
        </span>
        {children}
      </div>
    </div>
  );
}

export default function EventDetailsPage() {
  const { id } = useParams();
  const eventQuery = useQuery({
    queryKey: eventKeys.detail(id),
    queryFn: () => getEvent(id),
  });
  const seatsQuery = useQuery({
    queryKey: eventKeys.seats(id),
    queryFn: () => getSeats(id),
    enabled: eventQuery.isSuccess,
    staleTime: 0,
  });
  usePageTitle(eventQuery.data?.name ?? "Event");

  if (eventQuery.isPending) return <PageSkeleton label="Loading event" />;
  if (eventQuery.isError)
    return (
      <EventLoadError
        error={eventQuery.error}
        onRetry={() => eventQuery.refetch()}
      />
    );

  const event = eventQuery.data;
  const sections = seatsQuery.data ? groupSeats(seatsQuery.data) : [];
  const available = seatsQuery.data ? countAvailable(seatsQuery.data) : null;
  const soldOut = seatsQuery.data
    ? seatsQuery.data.length > 0 && available === 0
    : false;
  const sale = saleState(event);
  const canChoose = sale === "onSale" && !soldOut && seatsQuery.isSuccess;

  let blocked = null;
  if (sale === "upcoming")
    blocked = `Tickets go on sale ${formatDateTimeZone(event.on_sale_at)}.`;
  else if (sale === "ended")
    blocked = "Ticket sales for this event have ended.";
  else if (soldOut)
    blocked = seatsQuery.data.some((seat) => seat.status === "held")
      ? "Every seat is sold or on hold. Held seats come back if they are not paid in time."
      : "Every seat is sold.";

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded font-label text-label-lg text-on-surface-variant hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Icon name="arrow_back" size={18} />
          Back to Events
        </Link>
      </div>

      <div className="overflow-hidden rounded border border-outline-variant bg-surface-card">
        <div className="aspect-[16/9] w-full bg-surface-muted md:aspect-[21/9]">
          <img
            src={eventImage(event.id)}
            alt=""
            className="h-full w-full object-cover"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="flex flex-col gap-8 lg:col-span-8">
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {available === null ? (
                <Skeleton className="h-6 w-28" />
              ) : soldOut ? (
                <Badge tone="sold" icon="block" mono>
                  Sold out
                </Badge>
              ) : (
                <Badge tone="primary" icon="check_circle" mono>
                  {seatsLeftText(available)}
                </Badge>
              )}
              {sale === "upcoming" && (
                <Badge tone="held" icon="schedule" mono>
                  Not on sale yet
                </Badge>
              )}
            </div>
            <h1 className="text-balance font-headline text-display-lg-mobile text-on-surface md:text-display-lg">
              {event.name}
            </h1>
            <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
              <InfoTile icon="calendar_today" label="Date & time">
                <span className="font-mono text-mono-md text-on-surface">
                  {formatDateTimeZone(event.starts_at)}
                </span>
              </InfoTile>
              <InfoTile icon="location_on" label="Venue">
                <span className="font-body text-body-md text-on-surface">
                  {event.venue_name}
                </span>
              </InfoTile>
            </div>
          </section>

          {event.description?.trim() && (
            <section className="flex flex-col gap-3 border-t border-outline-variant pt-6">
              <h2 className="font-headline text-headline-md text-on-surface">
                About this event
              </h2>
              <p className="max-w-prose whitespace-pre-line text-pretty font-body text-body-md text-on-surface-variant">
                {event.description}
              </p>
            </section>
          )}

          <section className="flex flex-col gap-4 border-t border-outline-variant pt-6">
            <h2 className="font-headline text-headline-md text-on-surface">
              Price tiers
            </h2>
            {seatsQuery.isPending ? (
              <div
                className="grid grid-cols-1 gap-4 sm:grid-cols-2"
                role="status"
              >
                <span className="sr-only">Loading price tiers…</span>
                <Skeleton className="h-28" />
                <Skeleton className="h-28" />
              </div>
            ) : seatsQuery.isError ? (
              <p className="font-body text-body-sm text-error">
                Seat prices could not be loaded. {seatsQuery.error.message}
              </p>
            ) : (
              <ul className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2">
                {sections.map((section) => (
                  <li key={section.name}>
                    <Card
                      as="article"
                      className="flex h-full flex-col gap-3 p-5"
                    >
                      <header className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-title text-title-md text-on-surface">
                            {section.name}
                          </h3>
                          <p className="font-body text-body-sm text-on-surface-variant">
                            {section.rowLabel} · {section.total} seats
                          </p>
                        </div>
                        <span className="font-mono text-mono-lg text-on-surface">
                          {priceText(section, event.currency)}
                        </span>
                      </header>
                      <div className="mt-auto flex items-center justify-between border-t border-outline-variant pt-2">
                        <span
                          className={`font-mono text-mono-sm ${section.available ? "text-primary" : "text-on-surface-variant"}`}
                        >
                          {section.available
                            ? seatsLeftText(section.available)
                            : "Sold out"}
                        </span>
                        <span className="font-label text-label-sm text-on-surface-variant">
                          Reserved seating
                        </span>
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:col-span-4">
          <Card as="article" className="flex flex-col gap-5 p-6">
            <header className="flex items-baseline justify-between gap-4 border-b border-outline-variant pb-4">
              <div className="flex flex-col gap-0.5">
                <span className="font-label text-label-sm text-on-surface-variant">
                  Tickets from
                </span>
                <span className="font-mono text-mono-lg text-on-surface">
                  {event.price_from_minor != null
                    ? formatMoney(event.price_from_minor, event.currency)
                    : "–"}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 text-right">
                <span className="font-label text-label-sm text-on-surface-variant">
                  Live availability
                </span>
                <span className="font-mono text-mono-md text-primary">
                  {available === null ? "…" : seatsLeftText(available)}
                </span>
              </div>
            </header>
            <div className="flex flex-col gap-3">
              {canChoose ? (
                <ButtonLink to={`/events/${event.id}/seats`} block>
                  <Icon name="event_seat" />
                  Choose seats
                </ButtonLink>
              ) : (
                <Button block disabled aria-describedby="choose-blocked">
                  <Icon name="event_seat" />
                  Choose seats
                </Button>
              )}
              <p
                id="choose-blocked"
                className="text-pretty font-body text-body-sm text-on-surface-variant"
              >
                {blocked ??
                  "Two people can never buy the same seat. The seats you pick are locked for you alone while you pay."}
              </p>
            </div>
            <footer className="flex flex-col gap-2.5 border-t border-outline-variant pt-4">
              <span className="font-label text-label-sm text-on-surface-variant">
                Seat map states
              </span>
              <SeatLegend className="!gap-x-4" />
            </footer>
          </Card>
        </aside>
      </div>
    </div>
  );
}
