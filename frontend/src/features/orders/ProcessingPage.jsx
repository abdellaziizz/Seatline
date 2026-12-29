import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { getOrder, orderKeys } from "../../api/orders.js";
import usePageTitle from "../../hooks/usePageTitle.js";
import Card from "../../components/Card.jsx";
import Alert from "../../components/Alert.jsx";
import Spinner from "../../components/Spinner.jsx";
import { PageSkeleton } from "../../components/Skeleton.jsx";
import { formatMoney } from "../../lib/money.js";
import { shortId } from "../../lib/ids.js";
import OrderProgress from "./OrderProgress.jsx";
import OrderLoadError from "./OrderLoadError.jsx";
import { seatsSummary } from "./orderText.js";

// Poll every 1 s, then every 3 s after 15 s. After 60 s say it is slow, but
// keep polling: waiting alone is never shown as a failure.
export const FAST_POLL_MS = 1000;
export const SLOW_POLL_MS = 3000;
export const FAST_FOR_MS = 15_000;
export const SLOW_NOTICE_AFTER_MS = 60_000;

export default function ProcessingPage() {
  usePageTitle("Payment pending");
  const { id } = useParams();
  const [startedAt] = useState(() => Date.now());
  const [slow, setSlow] = useState(false);

  const query = useQuery({
    queryKey: orderKeys.detail(id),
    queryFn: () => getOrder(id),
    staleTime: 0,
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      if (status && status !== "pending") return false;
      if (q.state.error?.status === 404) return false;
      return Date.now() - startedAt < FAST_FOR_MS ? FAST_POLL_MS : SLOW_POLL_MS;
    },
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_NOTICE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (query.isPending) return <PageSkeleton label="Checking your payment" />;
  if (query.isError && !query.data)
    return (
      <OrderLoadError error={query.error} onRetry={() => query.refetch()} />
    );

  const order = query.data;
  // paid -> confirmation, failed -> the failure view; both on /orders/:id
  if (order.status !== "pending")
    return <Navigate to={`/orders/${order.id}`} replace />;

  return (
    <div className="mx-auto flex max-w-3xl flex-col justify-center py-4 md:py-8">
      <Card className="flex flex-col gap-8 p-6 md:p-10">
        <OrderProgress />
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-primary bg-primary-container text-primary">
            <Spinner size={24} />
          </div>
          <h1 className="text-balance font-headline text-headline-lg text-on-surface">
            Waiting for confirmation from the payment provider
          </h1>
          <p className="max-w-md text-pretty font-body text-body-md text-on-surface-variant">
            Your seats stay reserved for you while the payment is confirmed. You
            can keep this tab open; the page updates by itself.
          </p>
        </div>

        <div aria-live="polite" className="flex flex-col gap-3">
          {slow && (
            <Alert tone="info" role="status">
              This is taking longer than usual. We are still checking. You can
              also follow it later from{" "}
              <Link to={`/orders/${order.id}`} className="font-label underline">
                your order page
              </Link>
              .
            </Alert>
          )}
          {query.isError && (
            <Alert tone="warning" role="status">
              Connection problem. Still trying…
            </Alert>
          )}
        </div>

        <dl className="grid grid-cols-1 gap-4 rounded border border-outline-variant bg-surface p-4 sm:grid-cols-3">
          <div className="flex flex-col gap-0.5">
            <dt className="font-label text-label-sm text-on-surface-variant">
              Order ID
            </dt>
            <dd
              className="font-mono text-mono-md text-on-surface"
              title={order.id}
            >
              {shortId(order.id)}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="font-label text-label-sm text-on-surface-variant">
              Seats
            </dt>
            <dd className="font-mono text-mono-md text-on-surface">
              {seatsSummary(order.items)}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 sm:text-right">
            <dt className="font-label text-label-sm text-on-surface-variant">
              Amount
            </dt>
            <dd className="font-mono text-mono-md text-on-surface">
              {formatMoney(order.total_minor, order.currency)}
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}
