import { useEffect } from "react";
import { Link, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getOrder, orderKeys } from "../../api/orders.js";
import { eventKeys } from "../../api/events.js";
import usePageTitle from "../../hooks/usePageTitle.js";
import Card from "../../components/Card.jsx";
import Icon from "../../components/Icon.jsx";
import Alert from "../../components/Alert.jsx";
import ErrorState from "../../components/ErrorState.jsx";
import { ButtonLink } from "../../components/Button.jsx";
import { PageSkeleton } from "../../components/Skeleton.jsx";
import { formatDateTimeZone } from "../../lib/dates.js";
import { formatMoney } from "../../lib/money.js";
import { shortId } from "../../lib/ids.js";
import { removeHold } from "../../lib/holdStorage.js";
import OrderLoadError from "./OrderLoadError.jsx";
import TicketCard from "./TicketCard.jsx";
import { failureText, seatsSummary } from "./orderText.js";

function Detail({ label, children, large = false }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="font-label text-label-sm text-on-surface-variant">
        {label}
      </dt>
      <dd
        className={`font-mono text-on-surface ${large ? "text-mono-lg" : "text-mono-md"}`}
      >
        {children}
      </dd>
    </div>
  );
}

function OrderDetails({ order, totalLabel }) {
  return (
    <dl className="grid grid-cols-1 gap-4 border-t border-outline-variant pt-4 sm:grid-cols-2">
      <Detail label="Date & time">
        {formatDateTimeZone(order.event?.starts_at)}
      </Detail>
      <Detail label="Seats">{seatsSummary(order.items)}</Detail>
      <Detail label="Order ID">
        <span title={order.id}>{shortId(order.id)}</span>
      </Detail>
      <Detail label={totalLabel} large>
        {formatMoney(order.total_minor, order.currency)}
      </Detail>
    </dl>
  );
}

function PaidOrder({ order }) {
  const count = order.tickets.length;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <section className="flex flex-col items-center gap-3 text-center">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-primary text-on-primary">
          <Icon name="check" size={26} />
        </div>
        <h1 className="font-headline text-display-lg-mobile text-on-surface md:text-display-lg">
          Your seats are confirmed
        </h1>
        <p className="font-body text-body-md text-on-surface-variant">
          Order{" "}
          <span className="font-mono text-mono-md text-on-surface">
            {shortId(order.id)}
          </span>{" "}
          is paid and your QR {count === 1 ? "ticket is" : "tickets are"} ready.
        </p>
      </section>

      <Card as="article" className="flex flex-col overflow-hidden">
        <div className="flex flex-col gap-6 p-6 md:p-8">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-mono-sm uppercase text-primary">
              Confirmed · {count} {count === 1 ? "ticket" : "tickets"}
            </span>
            <h2 className="font-headline text-headline-md text-on-surface">
              {order.event?.name}
            </h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              {order.event?.venue_name}
            </p>
          </div>
          <OrderDetails order={order} totalLabel="Total paid" />
          <section
            aria-labelledby="tickets-heading"
            className="flex flex-col gap-3"
          >
            <h3
              id="tickets-heading"
              className="font-title text-title-md text-on-surface"
            >
              Tickets
            </h3>
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {order.tickets.map((ticket) => (
                <TicketCard key={ticket.id} ticket={ticket} />
              ))}
            </ul>
            <p className="font-body text-body-sm text-on-surface-variant">
              Show one QR code per seat at the entrance.
            </p>
          </section>
        </div>
        <footer className="flex flex-col items-center justify-end gap-3 border-t border-outline-variant bg-surface px-6 py-4 sm:flex-row md:px-8">
          <ButtonLink variant="secondary" to="/" className="w-full sm:w-auto">
            Browse events
          </ButtonLink>
          <ButtonLink to="/orders" className="w-full sm:w-auto">
            View my orders
          </ButtonLink>
        </footer>
      </Card>
    </div>
  );
}

function FailedOrder({ order }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <ErrorState
        icon={
          order.failure_reason === "seats_lost"
            ? "currency_exchange"
            : "credit_card_off"
        }
        tone="error"
        code={order.failure_reason ?? undefined}
        title={
          order.status === "cancelled"
            ? "This order was cancelled"
            : failureText(order.failure_reason)
        }
        headingLevel={1}
        actions={
          <>
            <ButtonLink variant="secondary" to="/orders">
              My orders
            </ButtonLink>
            <ButtonLink to={`/events/${order.event_id}/seats`}>
              Choose seats again
            </ButtonLink>
          </>
        }
      >
        <p>
          {order.event?.name} · order{" "}
          <span className="font-mono">{shortId(order.id)}</span>. This hold
          can't be used again; choose seats again to buy tickets.
        </p>
      </ErrorState>
    </div>
  );
}

function PendingOrder({ order }) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <Alert tone="info" role="status" title="Payment pending">
        The payment provider has not answered yet.{" "}
        <Link
          to={`/orders/${order.id}/processing`}
          className="font-label underline"
        >
          Follow the payment
        </Link>
      </Alert>
      <Card as="article" className="flex flex-col gap-6 p-6 md:p-8">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-on-surface">
            {order.event?.name}
          </h1>
          <p className="font-body text-body-sm text-on-surface-variant">
            {order.event?.venue_name}
          </p>
        </div>
        <OrderDetails order={order} totalLabel="Amount" />
      </Card>
    </div>
  );
}

// Confirmation page; also shows pending and failed orders.
export default function OrderPage() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: orderKeys.detail(id),
    queryFn: () => getOrder(id),
  });
  const order = query.data;
  usePageTitle(
    order?.status === "paid"
      ? "Your tickets"
      : order?.status === "failed"
        ? "Payment failed"
        : "Order",
  );

  // A final order no longer needs the browser's copy of its hold, and the
  // seat map has changed (sold, or released).
  const final = order && order.status !== "pending";
  useEffect(() => {
    if (!final) return;
    removeHold(order.hold_id);
    queryClient.invalidateQueries({
      queryKey: eventKeys.seats(order.event_id),
    });
  }, [final, order?.hold_id, order?.event_id, queryClient]);

  if (query.isPending) return <PageSkeleton label="Loading your order" />;
  if (query.isError)
    return (
      <OrderLoadError error={query.error} onRetry={() => query.refetch()} />
    );
  if (order.status === "paid") return <PaidOrder order={order} />;
  if (order.status === "failed" || order.status === "cancelled")
    return <FailedOrder order={order} />;
  return <PendingOrder order={order} />;
}
