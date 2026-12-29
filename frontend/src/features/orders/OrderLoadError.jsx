import ErrorState from "../../components/ErrorState.jsx";
import Button, { ButtonLink } from "../../components/Button.jsx";

export default function OrderLoadError({ error, onRetry }) {
  const notFound = error?.status === 404;
  return (
    <div className="mx-auto max-w-xl">
      <ErrorState
        icon={notFound ? "receipt_long" : "error"}
        tone={notFound ? "neutral" : "error"}
        code={error?.code}
        title={notFound ? "Order not found" : "We couldn't load this order"}
        headingLevel={1}
        actions={
          <>
            {!notFound && (
              <Button variant="secondary" onClick={onRetry}>
                Try again
              </Button>
            )}
            <ButtonLink to="/orders">My orders</ButtonLink>
          </>
        }
      >
        {notFound
          ? "This order does not exist, or it belongs to another account."
          : error?.message}
      </ErrorState>
    </div>
  );
}
