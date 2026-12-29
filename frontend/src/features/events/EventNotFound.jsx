import ErrorState from "../../components/ErrorState.jsx";
import Button, { ButtonLink } from "../../components/Button.jsx";

// 404 (draft, cancelled or deleted events are not public) or a load error.
export default function EventLoadError({ error, onRetry }) {
  const notFound = error?.status === 404;
  return (
    <div className="mx-auto max-w-xl">
      <ErrorState
        icon={notFound ? "event_busy" : "error"}
        tone={notFound ? "neutral" : "error"}
        code={error?.code}
        title={notFound ? "Event not found" : "We couldn't load this event"}
        headingLevel={1}
        actions={
          <>
            {!notFound && onRetry && (
              <Button variant="secondary" onClick={onRetry}>
                Try again
              </Button>
            )}
            <ButtonLink to="/">Browse events</ButtonLink>
          </>
        }
      >
        {notFound
          ? "This event is not on sale, or it no longer exists."
          : error?.message}
      </ErrorState>
    </div>
  );
}
