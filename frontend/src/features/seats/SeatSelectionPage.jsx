import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { eventKeys, getEvent, getSeats } from "../../api/events.js";
import { createHold } from "../../api/holds.js";
import { useAuth } from "../../auth/AuthProvider.jsx";
import usePageTitle from "../../hooks/usePageTitle.js";
import useRetryAfter from "../../hooks/useRetryAfter.js";
import Icon from "../../components/Icon.jsx";
import Card from "../../components/Card.jsx";
import Alert from "../../components/Alert.jsx";
import Button from "../../components/Button.jsx";
import ErrorState from "../../components/ErrorState.jsx";
import Skeleton, { PageSkeleton } from "../../components/Skeleton.jsx";
import { formatEventDate } from "../../lib/dates.js";
import { formatMoney, sumMinor } from "../../lib/money.js";
import {
  MAX_SEATS_PER_HOLD,
  groupSeats,
  joinLabels,
  seatShortLabel,
} from "../../lib/seats.js";
import {
  activeHoldsFor,
  loadSelection,
  saveHold,
  saveSelection,
} from "../../lib/holdStorage.js";
import EventLoadError from "../events/EventNotFound.jsx";
import { saleState } from "../events/saleState.js";
import SeatLegend from "./SeatLegend.jsx";
import SeatMap from "./SeatMap.jsx";
import { describeHoldError } from "./holdErrors.js";

const SEAT_POLL_MS = 5000;

const eventSnapshot = (event) => ({
  id: event.id,
  name: event.name,
  venue_name: event.venue_name,
  starts_at: event.starts_at,
  currency: event.currency,
});

const seatSnapshot = ({ seat_id, section, row, number, price_minor }) => ({
  seat_id,
  section,
  row,
  number,
  price_minor,
});

function MapSkeleton() {
  return (
    <div role="status" className="flex flex-col items-center gap-2">
      <span className="sr-only">Loading the seat map…</span>
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-8 w-full max-w-lg" />
      ))}
    </div>
  );
}

export default function SeatSelectionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { status: authStatus } = useAuth();
  const retryAfter = useRetryAfter();

  const eventQuery = useQuery({
    queryKey: eventKeys.detail(id),
    queryFn: () => getEvent(id),
  });
  // Poll every 5 s while the tab is visible (TanStack pauses intervals for
  // hidden tabs: refetchIntervalInBackground is false).
  const seatsQuery = useQuery({
    queryKey: eventKeys.seats(id),
    queryFn: () => getSeats(id),
    enabled: eventQuery.isSuccess,
    refetchInterval: SEAT_POLL_MS,
    staleTime: 0,
  });
  usePageTitle(
    eventQuery.data ? `Seats · ${eventQuery.data.name}` : "Choose seats",
  );

  const event = eventQuery.data;
  const seats = seatsQuery.data;

  // Selection = seat ids in click order; kept in sessionStorage so "sign in
  // first" comes back with it.
  const [selection, setSelection] = useState(() => loadSelection(id));
  const [notice, setNotice] = useState(null);
  const selectionRef = useRef(selection);
  useLayoutEffect(() => {
    selectionRef.current = selection;
  });
  useEffect(() => saveSelection(id, selection), [id, selection]);

  const seatsById = useMemo(
    () => new Map((seats ?? []).map((seat) => [seat.seat_id, seat])),
    [seats],
  );
  const sections = useMemo(() => groupSeats(seats ?? []), [seats]);

  // My own holds (the seat map reports them as "held", like anyone else's).
  // Re-read whenever the seat map changes.
  const myHolds = useMemo(() => (seats ? activeHoldsFor(id) : []), [id, seats]);
  const mineIds = useMemo(
    () => new Set(myHolds.flatMap((hold) => hold.seatIds)),
    [myHolds],
  );
  const selectedIds = useMemo(() => new Set(selection), [selection]);

  // A selected seat that became unavailable (someone else held or bought it)
  // is removed, and the user is told which one. Done while rendering, only
  // when a new seat map arrives (React's "adjust state on prop change").
  const [checkedSeats, setCheckedSeats] = useState(null);
  if (seats && seats !== checkedSeats) {
    setCheckedSeats(seats);
    const lost = selection.filter(
      (seatId) => seatsById.get(seatId)?.status !== "available",
    );
    if (lost.length) {
      setSelection(selection.filter((seatId) => !lost.includes(seatId)));
      const labels = lost
        .map((seatId) => seatsById.get(seatId))
        .filter(Boolean)
        .map(seatShortLabel);
      if (labels.length) {
        const many = labels.length > 1;
        setNotice({
          kind: "error",
          text: `${joinLabels(labels)} ${many ? "are" : "is"} no longer available and ${many ? "were" : "was"} removed from your selection.`,
        });
      }
    }
  }

  const toggle = useCallback((seatId) => {
    const current = selectionRef.current;
    if (current.includes(seatId)) {
      setSelection(current.filter((x) => x !== seatId));
      return;
    }
    if (current.length >= MAX_SEATS_PER_HOLD) {
      setNotice({
        kind: "warning",
        text: `You can hold up to ${MAX_SEATS_PER_HOLD} seats at a time.`,
      });
      return;
    }
    setSelection([...current, seatId]);
  }, []);

  const hold = useMutation({
    mutationFn: createHold,
    onSuccess: (data) => {
      const snapshot = data.seatIds
        .map((seatId) => seatsById.get(seatId))
        .filter(Boolean)
        .map(seatSnapshot);
      saveHold(data, { event: eventSnapshot(event), seats: snapshot });
      setSelection([]);
      saveSelection(id, []);
      navigate(`/checkout/${data.holdId}`);
    },
    onError: (error, variables) => {
      const kept = variables.seatIds.filter(
        (seatId) => !(error.details?.unavailableSeatIds ?? []).includes(seatId),
      );
      const described = describeHoldError(error, {
        seatsById,
        event,
        keptCount: kept.length,
      });
      if (described.unavailableIds?.length) {
        const taken = new Set(described.unavailableIds);
        setSelection((current) => current.filter((x) => !taken.has(x)));
      }
      if (described.kind === "rateLimited")
        retryAfter.start(error.retryAfterSeconds ?? 10);
      if (error.code === "EVENT_NOT_ON_SALE" || error.code === "NOT_FOUND")
        queryClient.invalidateQueries({ queryKey: eventKeys.detail(id) });
      setNotice(described);
    },
    // Refetch the map after EVERY hold attempt.
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: eventKeys.seats(id) }),
  });

  if (eventQuery.isPending)
    return <PageSkeleton label="Loading the seat map" />;
  if (eventQuery.isError)
    return (
      <EventLoadError
        error={eventQuery.error}
        onRetry={() => eventQuery.refetch()}
      />
    );

  const sale = saleState(event);
  const selectedSeats = selection
    .map((seatId) => seatsById.get(seatId))
    .filter(Boolean);
  const totalMinor = sumMinor(selectedSeats.map((seat) => seat.price_minor));
  const rateLimited = retryAfter.secondsLeft > 0;
  const signedIn = authStatus === "signedIn";
  const canHold =
    sale === "onSale" &&
    selectedSeats.length > 0 &&
    !rateLimited &&
    !hold.isPending;

  const sendHold = () => {
    if (!signedIn) {
      // the selection is already in sessionStorage
      navigate("/login", { state: { from: location.pathname } });
      return;
    }
    setNotice(null);
    hold.mutate({
      eventId: id,
      seatIds: selectedSeats.map((seat) => seat.seat_id),
    });
  };

  const holdLabel = rateLimited
    ? `Try again in ${retryAfter.secondsLeft}s`
    : signedIn
      ? "Hold seats"
      : "Sign in to hold seats";

  const noticeView = (() => {
    if (!notice) return null;
    if (notice.kind === "rateLimited") {
      return (
        <Alert tone="warning" onDismiss={() => setNotice(null)}>
          {rateLimited
            ? `Too many attempts. You can try again in ${retryAfter.secondsLeft} seconds.`
            : "You can try again now."}
        </Alert>
      );
    }
    return (
      <Alert
        tone={notice.kind === "warning" ? "warning" : "error"}
        onDismiss={() => setNotice(null)}
      >
        <span>{notice.text}</span>
        {notice.kind === "retry" && (
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            onClick={sendHold}
            disabled={!canHold}
          >
            Try again
          </Button>
        )}
      </Alert>
    );
  })();

  const latestHold = myHolds[myHolds.length - 1];

  return (
    <div className="flex flex-col gap-6 pb-24 lg:pb-0">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
        <div className="flex flex-col gap-1">
          <Link
            to={`/events/${id}`}
            className="inline-flex w-fit items-center gap-1.5 rounded font-label text-label-sm text-on-surface-variant hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Icon name="arrow_back" size={16} />
            Back to event details
          </Link>
          <h1 className="font-headline text-headline-lg text-on-surface">
            Choose your seats
          </h1>
          <p className="font-body text-body-sm text-on-surface-variant">
            {event.name} · {formatEventDate(event.starts_at)} ·{" "}
            {event.venue_name}
          </p>
        </div>
        <div className="flex w-full max-w-lg flex-col gap-2" aria-live="polite">
          {noticeView}
        </div>
      </div>

      {sale !== "onSale" && (
        <Alert tone="warning" role="status">
          {sale === "upcoming"
            ? `This event is not on sale yet. Tickets go on sale ${formatEventDate(event.on_sale_at)}.`
            : "Ticket sales for this event have ended."}
        </Alert>
      )}

      {latestHold && (
        <Alert tone="info" role="status">
          You already have {latestHold.seatIds.length}{" "}
          {latestHold.seatIds.length === 1 ? "seat" : "seats"} on hold for this
          event.{" "}
          <Link
            to={`/checkout/${latestHold.holdId}`}
            className="font-label underline"
          >
            Continue to checkout
          </Link>
        </Alert>
      )}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <Card
          as="section"
          aria-label="Seat map"
          className="flex min-w-0 flex-col gap-6 p-5 md:p-6 lg:col-span-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-outline-variant pb-4">
            <SeatLegend
              states={
                mineIds.size
                  ? ["available", "selected", "mine", "held", "sold"]
                  : ["available", "selected", "held", "sold"]
              }
            />
            {seats && (
              <span className="font-mono text-mono-sm text-on-surface-variant">
                {seats.length} seats
              </span>
            )}
          </div>
          <div className="flex h-9 w-full max-w-xl items-center justify-center self-center rounded border border-outline-variant bg-surface-muted">
            <span className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-variant">
              Stage
            </span>
          </div>
          {seatsQuery.isPending ? (
            <MapSkeleton />
          ) : seatsQuery.isError && !seats ? (
            <ErrorState
              title="We couldn't load the seat map"
              code={seatsQuery.error.code}
              actions={
                <Button onClick={() => seatsQuery.refetch()}>Try again</Button>
              }
            >
              {seatsQuery.error.message}
            </ErrorState>
          ) : (
            <SeatMap
              sections={sections}
              totalSeats={seats.length}
              currency={event.currency}
              selectedIds={selectedIds}
              mineIds={mineIds}
              onToggle={toggle}
            />
          )}
        </Card>

        <aside
          id="your-selection"
          className="lg:sticky lg:top-24 lg:col-span-4"
        >
          <Card as="article" className="flex flex-col gap-5 p-6">
            <header className="flex items-center justify-between gap-2 border-b border-outline-variant pb-4">
              <div>
                <h2 className="font-headline text-headline-md text-on-surface">
                  Your selection
                </h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Up to {MAX_SEATS_PER_HOLD} seats per hold
                </p>
              </div>
              <span
                aria-label={`${selectedSeats.length} selected`}
                className="inline-flex h-7 min-w-[28px] items-center justify-center rounded-full bg-primary-container px-2 font-mono text-mono-sm text-on-primary-container"
              >
                {selectedSeats.length}
              </span>
            </header>

            {selectedSeats.length === 0 ? (
              <p className="py-3 text-center font-body text-body-sm text-on-surface-variant">
                Select one or more available seats on the map.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {selectedSeats.map((seat) => (
                  <li
                    key={seat.seat_id}
                    className="flex items-center justify-between gap-3 rounded border border-outline-variant bg-surface px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-sm bg-primary px-1 font-mono text-mono-sm text-on-primary">
                        {seat.row}
                        {seat.number}
                      </span>
                      <div className="flex min-w-0 flex-col">
                        <span className="font-label text-label-sm text-on-surface">
                          Row {seat.row} · Seat {seat.number}
                        </span>
                        <span className="truncate font-body text-body-sm text-on-surface-variant">
                          {seat.section}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="font-mono text-mono-md text-on-surface">
                        {formatMoney(seat.price_minor, event.currency)}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggle(seat.seat_id)}
                        aria-label={`Remove ${seatShortLabel(seat)}`}
                        className="rounded-sm p-1 text-on-surface-variant hover:bg-surface-muted hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <Icon name="close" size={16} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex items-center justify-between border-t border-outline-variant pt-4">
              <span className="font-title text-title-md text-on-surface">
                Total
              </span>
              <span className="font-mono text-mono-lg text-on-surface">
                {formatMoney(totalMinor, event.currency)}
              </span>
            </div>

            <footer className="flex flex-col gap-3">
              <Button
                block
                onClick={sendHold}
                disabled={!canHold}
                loading={hold.isPending}
              >
                {!hold.isPending && <Icon name="lock" />}
                {holdLabel}
              </Button>
              <p className="text-center font-body text-body-sm text-on-surface-variant">
                Held seats are locked for you alone. The timer starts on the
                next page.
              </p>
            </footer>
          </Card>
        </aside>
      </div>

      {/* Small screens: the total and the button stay in reach. */}
      <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-outline-variant bg-surface-card px-4 py-3 lg:hidden">
        <a
          href="#your-selection"
          className="flex flex-col rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="font-label text-label-sm text-on-surface-variant">
            {selectedSeats.length} selected
          </span>
          <span className="font-mono text-mono-md text-on-surface">
            {formatMoney(totalMinor, event.currency)}
          </span>
        </a>
        <Button onClick={sendHold} disabled={!canHold} loading={hold.isPending}>
          {holdLabel}
        </Button>
      </div>
    </div>
  );
}
