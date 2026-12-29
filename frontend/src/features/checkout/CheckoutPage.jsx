import { useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { checkout } from "../../api/orders.js";
import { releaseHold } from "../../api/holds.js";
import { eventKeys } from "../../api/events.js";
import usePageTitle from "../../hooks/usePageTitle.js";
import useCountdown from "../../hooks/useCountdown.js";
import useRetryAfter from "../../hooks/useRetryAfter.js";
import { useToast } from "../../components/Toast.jsx";
import Card from "../../components/Card.jsx";
import Icon from "../../components/Icon.jsx";
import Badge from "../../components/Badge.jsx";
import Alert from "../../components/Alert.jsx";
import Dialog from "../../components/Dialog.jsx";
import ErrorState from "../../components/ErrorState.jsx";
import Button, { ButtonLink } from "../../components/Button.jsx";
import { getHold, removeHold, updateHold } from "../../lib/holdStorage.js";
import HoldTimer from "./HoldTimer.jsx";
import OrderSummary from "./OrderSummary.jsx";

const METHODS = [
  {
    value: "fake_ok",
    label: "Test payment: succeeds",
    hint: "The test provider approves the payment and your tickets are issued.",
  },
  {
    value: "fake_declined",
    label: "Test payment: declined",
    hint: "The test provider declines the payment and your seats are released.",
  },
];

const EXPIRED_CODES = new Set(["HOLD_NOT_VALID", "HOLD_NOT_FOUND"]);

function HoldExpired({ hold, code }) {
  return (
    <div className="mx-auto max-w-xl">
      <ErrorState
        icon="timer_off"
        tone="held"
        code={code}
        title="Your hold expired"
        headingLevel={1}
        actions={
          <ButtonLink to={`/events/${hold.eventId}/seats`}>
            Choose seats again
          </ButtonLink>
        }
      >
        The seats were released so other people can buy them. Nothing was
        charged.
      </ErrorState>
    </div>
  );
}

function HoldMissing() {
  return (
    <div className="mx-auto max-w-xl">
      <ErrorState
        icon="search_off"
        tone="neutral"
        title="We can't find this hold"
        headingLevel={1}
        actions={
          <>
            <ButtonLink variant="secondary" to="/orders">
              My orders
            </ButtonLink>
            <ButtonLink to="/">Browse events</ButtonLink>
          </>
        }
      >
        Holds are kept in this browser tab. It may have been made in another
        tab, or it has already been paid or released.
      </ErrorState>
    </div>
  );
}

export default function CheckoutPage() {
  usePageTitle("Checkout");
  const { holdId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const releaseWait = useRetryAfter();

  const [hold, setHold] = useState(() => getHold(holdId));
  const [method, setMethod] = useState(hold?.paymentMethod ?? "fake_ok");
  const [payError, setPayError] = useState(null);
  const [releaseError, setReleaseError] = useState(null);
  const [confirmRelease, setConfirmRelease] = useState(false);
  // Blocks a second click in the same tick, before React re-renders.
  const sending = useRef(false);
  const secondsLeft = useCountdown(hold?.expiresAt);

  const pay = useMutation({
    mutationFn: checkout,
    onSuccess: ({ order }) => {
      updateHold(holdId, { orderId: order.id });
      navigate(`/orders/${order.id}/processing`, { replace: true });
    },
    onError: (error) => {
      sending.current = false;
      if (EXPIRED_CODES.has(error.code)) {
        setHold(updateHold(holdId, { invalidCode: error.code }));
      }
      setPayError(error);
    },
  });

  const release = useMutation({
    mutationFn: releaseHold,
    onSuccess: () => {
      removeHold(holdId);
      queryClient.invalidateQueries({
        queryKey: eventKeys.seats(hold.eventId),
      });
      toast.show("Your seats were released.", { tone: "success" });
      navigate(`/events/${hold.eventId}/seats`, { replace: true });
    },
    onError: (error) => {
      setConfirmRelease(false);
      if (error.code === "HOLD_NOT_FOUND") {
        removeHold(holdId);
        queryClient.invalidateQueries({
          queryKey: eventKeys.seats(hold.eventId),
        });
        toast.show("This hold had already ended.");
        navigate(`/events/${hold.eventId}/seats`, { replace: true });
        return;
      }
      if (error.code === "RATE_LIMITED")
        releaseWait.start(error.retryAfterSeconds ?? 10);
      setReleaseError(error);
    },
  });

  if (!hold) return <HoldMissing />;
  if (hold.orderId)
    return <Navigate to={`/orders/${hold.orderId}/processing`} replace />;
  if (hold.invalidCode)
    return <HoldExpired hold={hold} code={hold.invalidCode} />;

  const sent = Boolean(hold.sentAt);
  // Once Pay was sent, the server owns the clock (it extends the hold for
  // the payment), so expiry only applies to a hold that was never sent.
  if (!sent && secondsLeft <= 0) return <HoldExpired hold={hold} />;

  const lockedMethod = hold.paymentMethod ?? method;

  const sendPayment = () => {
    if (sending.current || pay.isPending) return;
    sending.current = true;
    setPayError(null);
    // Save the choice and the "sent" mark BEFORE sending: a refresh or a
    // retry then reuses the same key with the same body.
    const saved = updateHold(holdId, {
      paymentMethod: lockedMethod,
      sentAt: hold.sentAt ?? new Date().toISOString(),
    });
    setHold(saved);
    pay.mutate({
      holdId,
      paymentMethod: saved.paymentMethod,
      idempotencyKey: saved.idempotencyKey,
    });
  };

  const payErrorView = (() => {
    if (!payError) return null;
    if (payError.code === "CONFLICT")
      return (
        <Alert title="This hold already has an order">
          Each hold can be paid once.{" "}
          <Link to="/orders" className="font-label underline">
            Go to My orders
          </Link>
        </Alert>
      );
    if (payError.code === "IDEMPOTENCY_KEY_REUSED")
      return (
        <Alert title="This request was already used with different details">
          <Link
            to={`/events/${hold.eventId}/seats`}
            className="font-label underline"
          >
            Choose seats again
          </Link>
        </Alert>
      );
    return (
      <Alert title="The payment request did not go through">
        {payError.message} Trying again is safe: you will never be charged
        twice.
      </Alert>
    );
  })();

  const terminalPayError =
    payError && ["CONFLICT", "IDEMPOTENCY_KEY_REUSED"].includes(payError.code);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8">
      <HoldTimer secondsLeft={secondsLeft} holdId={holdId} sent={sent} />

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <Card className="flex flex-col gap-6 p-6 md:p-8 lg:col-span-7">
          <header className="flex items-start justify-between gap-4 border-b border-outline-variant pb-4">
            <div className="flex flex-col gap-1">
              <h1 className="font-headline text-headline-lg text-on-surface">
                Payment
              </h1>
              <p className="font-body text-body-sm text-on-surface-variant">
                Complete the purchase to get your QR tickets.
              </p>
            </div>
            <Badge mono>Test mode</Badge>
          </header>

          <fieldset className="flex flex-col gap-3" disabled={sent}>
            <legend className="mb-3 font-label text-label-lg text-on-surface">
              Choose a test payment
            </legend>
            {METHODS.map((option) => {
              const checked = lockedMethod === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex cursor-pointer items-start gap-3 rounded border p-4 transition-colors duration-state-change has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
                    checked
                      ? "border-primary bg-primary-container text-on-primary-container"
                      : "border-outline-variant bg-surface-card hover:border-outline"
                  } ${sent ? "cursor-not-allowed opacity-80" : ""}`}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={option.value}
                    checked={checked}
                    onChange={() => setMethod(option.value)}
                    className="mt-1 border-outline text-primary focus:ring-0 focus:ring-offset-0"
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="font-label text-label-lg">
                      {option.label}
                    </span>
                    <span className="font-body text-body-sm text-on-surface-variant">
                      {option.hint}
                    </span>
                  </span>
                </label>
              );
            })}
            <p className="font-body text-body-sm text-on-surface-variant">
              This demo uses a test payment provider. No card details are asked
              for or stored.
            </p>
          </fieldset>

          {payErrorView}

          <div className="flex flex-col gap-3 pt-2">
            {!terminalPayError && (
              <Button
                block
                onClick={sendPayment}
                loading={pay.isPending}
                disabled={pay.isPending}
              >
                {payError ? "Try again" : "Pay now"}
              </Button>
            )}
            <p className="flex items-center justify-center gap-1.5 font-body text-body-sm text-on-surface-variant">
              <Icon name="verified_user" size={16} className="text-primary" />
              Safe to retry. You will never be charged twice.
            </p>
          </div>

          {/* Hidden once Pay was sent: the order owns the seats from then on. */}
          {!sent && (
            <div className="flex flex-col gap-2 border-t border-outline-variant pt-4">
              {releaseError && (
                <Alert
                  tone={
                    releaseError.code === "RATE_LIMITED" ? "warning" : "error"
                  }
                >
                  {releaseError.code === "RATE_LIMITED"
                    ? releaseWait.secondsLeft > 0
                      ? `Too many attempts. You can try again in ${releaseWait.secondsLeft} seconds.`
                      : "You can try again now."
                    : releaseError.message}
                </Alert>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => setConfirmRelease(true)}
                disabled={releaseWait.secondsLeft > 0 || pay.isPending}
              >
                <Icon name="undo" size={18} />
                Release seats
              </Button>
            </div>
          )}
        </Card>

        <aside className="lg:col-span-5">
          <OrderSummary event={hold.event} seats={hold.seats} />
        </aside>
      </div>

      <Dialog
        open={confirmRelease}
        title="Release these seats?"
        confirmLabel="Release seats"
        cancelLabel="Keep my seats"
        tone="danger"
        loading={release.isPending}
        onConfirm={() => {
          setReleaseError(null);
          release.mutate(holdId);
        }}
        onClose={() => setConfirmRelease(false)}
      >
        Other people will be able to buy them right away.
      </Dialog>
    </div>
  );
}
