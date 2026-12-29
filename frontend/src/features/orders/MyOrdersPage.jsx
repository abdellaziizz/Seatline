import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ORDERS_PAGE_SIZE,
  listOrders,
  orderListKey,
} from "../../api/orders.js";
import usePageTitle from "../../hooks/usePageTitle.js";
import Icon from "../../components/Icon.jsx";
import Button, { ButtonLink } from "../../components/Button.jsx";
import ErrorState from "../../components/ErrorState.jsx";
import Pagination from "../../components/Pagination.jsx";
import Skeleton from "../../components/Skeleton.jsx";
import { formatDate, formatTimestamp } from "../../lib/dates.js";
import { formatMoney } from "../../lib/money.js";
import { shortId } from "../../lib/ids.js";
import OrderStatusBadge from "./OrderStatusBadge.jsx";
import { failureText, seatsSummary } from "./orderText.js";

// The timeline uses ONLY real fields: created_at, paid_at, status and
// failure_reason. No invented provider steps, no card brand.
const timeline = (order) => {
  const seats = seatsSummary(order.items);
  const steps = [
    {
      key: "created",
      text: `Payment started for ${seats}`,
      at: order.created_at,
    },
  ];
  if (order.status === "paid") {
    const n = order.tickets.length;
    steps.push({
      key: "paid",
      text: `Payment confirmed, ${n} QR ${n === 1 ? "ticket" : "tickets"} issued`,
      at: order.paid_at,
      done: true,
    });
  } else if (order.status === "failed") {
    steps.push({
      key: "failed",
      text: failureText(order.failure_reason),
      error: true,
    });
  } else if (order.status === "cancelled") {
    steps.push({ key: "cancelled", text: "Order cancelled", error: true });
  } else {
    steps.push({
      key: "pending",
      text: "Waiting for the payment provider",
      pending: true,
    });
  }
  return steps;
};

function OrderRow({ order, initiallyOpen }) {
  const [open, setOpen] = useState(initiallyOpen);
  const panelId = useId();
  const muted = order.status === "failed" || order.status === "cancelled";
  return (
    <li>
      <article
        className={`overflow-hidden rounded border bg-surface-card ${open ? "border-primary" : "border-outline-variant"}`}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full flex-col justify-between gap-4 p-5 text-left transition-colors duration-state-change hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary md:flex-row md:items-center md:p-6"
        >
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2.5 font-mono text-mono-sm text-on-surface-variant">
              <span title={order.id}>ORDER {shortId(order.id)}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDate(order.created_at)}</span>
            </div>
            <h2 className="font-title text-title-md text-on-surface">
              {order.event?.name}
            </h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              {order.event?.venue_name} ·{" "}
              {order.items.length === 1 ? "Seat" : "Seats"}{" "}
              <span className="font-mono text-mono-sm text-on-surface">
                {seatsSummary(order.items)}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 md:gap-6">
            <span
              className={`font-mono text-mono-lg ${muted ? "text-on-surface-variant" : "text-on-surface"}`}
            >
              {formatMoney(order.total_minor, order.currency)}
            </span>
            <OrderStatusBadge status={order.status} />
            <Icon
              name={open ? "expand_less" : "expand_more"}
              className="text-on-surface-variant"
            />
          </div>
        </button>
        <div
          id={panelId}
          hidden={!open}
          className="flex flex-col gap-5 border-t border-outline-variant bg-surface px-5 pb-6 pt-5 md:px-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-label text-label-lg text-on-surface">
              Timeline
            </h3>
            {order.status === "paid" && (
              <Link
                to={`/orders/${order.id}`}
                className="font-label text-label-sm text-primary hover:underline"
              >
                View QR tickets
              </Link>
            )}
            {order.status === "pending" && (
              <Link
                to={`/orders/${order.id}/processing`}
                className="font-label text-label-sm text-primary hover:underline"
              >
                Follow the payment
              </Link>
            )}
            {muted && (
              <Link
                to={`/events/${order.event_id}/seats`}
                className="font-label text-label-sm text-primary hover:underline"
              >
                Choose seats again
              </Link>
            )}
          </div>
          <ol className="ml-2 flex flex-col gap-4 border-l-2 border-primary pl-5">
            {timeline(order).map((step) => (
              <li
                key={step.key}
                className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center"
              >
                <span
                  className={`inline-flex items-center gap-2 font-label text-label-lg ${
                    step.done
                      ? "text-primary"
                      : step.error
                        ? "text-error"
                        : "text-on-surface"
                  }`}
                >
                  {step.pending && <Icon name="schedule" size={16} />}
                  {step.error && <Icon name="error" size={16} />}
                  {step.text}
                </span>
                {step.at && (
                  <time
                    dateTime={step.at}
                    className={`font-mono text-mono-sm ${step.done ? "text-primary" : "text-on-surface-variant"}`}
                  >
                    {formatTimestamp(step.at)}
                  </time>
                )}
              </li>
            ))}
          </ol>
        </div>
      </article>
    </li>
  );
}

export default function MyOrdersPage() {
  usePageTitle("My orders");
  const [params, setParams] = useSearchParams();
  const pageParam = Number(params.get("page"));
  const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  const query = useQuery({
    queryKey: orderListKey(page),
    queryFn: () => listOrders({ page, limit: ORDERS_PAGE_SIZE }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const orders = query.data?.orders ?? [];

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8">
      <section className="flex flex-col gap-1.5">
        <h1 className="font-headline text-display-lg-mobile text-on-surface md:text-display-lg">
          My orders
        </h1>
        <p className="font-body text-body-md text-on-surface-variant">
          Your payments and QR tickets, newest first.
        </p>
      </section>

      {query.isPending ? (
        <div role="status" className="flex flex-col gap-4">
          <span className="sr-only">Loading your orders…</span>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : query.isError && !query.data ? (
        <ErrorState
          title="We couldn't load your orders"
          code={query.error.code}
          actions={<Button onClick={() => query.refetch()}>Try again</Button>}
        >
          {query.error.message}
        </ErrorState>
      ) : orders.length === 0 ? (
        <ErrorState
          icon="confirmation_number"
          tone="neutral"
          title={page > 1 ? "No orders on this page" : "No orders yet"}
          actions={<ButtonLink to="/">Browse events</ButtonLink>}
        >
          When you pay for seats, the order and its QR tickets appear here.
        </ErrorState>
      ) : (
        <>
          <ul
            aria-label="Order history"
            className={`flex flex-col gap-4 ${query.isPlaceholderData ? "opacity-60" : ""}`}
          >
            {orders.map((order, i) => (
              <OrderRow
                key={order.id}
                order={order}
                initiallyOpen={page === 1 && i === 0}
              />
            ))}
          </ul>
          <Pagination
            pagination={query.data.pagination}
            onPageChange={(next) =>
              setParams(next === 1 ? {} : { page: String(next) })
            }
            label="Order pages"
          />
        </>
      )}
    </div>
  );
}
