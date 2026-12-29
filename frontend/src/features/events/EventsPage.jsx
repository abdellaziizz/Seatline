import { useSearchParams } from "react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { EVENTS_PAGE_SIZE, eventKeys, listEvents } from "../../api/events.js";
import usePageTitle from "../../hooks/usePageTitle.js";
import Pagination from "../../components/Pagination.jsx";
import Skeleton from "../../components/Skeleton.jsx";
import ErrorState from "../../components/ErrorState.jsx";
import Button from "../../components/Button.jsx";
import EventCard from "./EventCard.jsx";

const readPage = (params) => {
  const page = Number(params.get("page"));
  return Number.isInteger(page) && page > 0 ? page : 1;
};

function EventsSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading events…</span>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div
            key={i}
            className="flex flex-col overflow-hidden rounded border border-outline-variant bg-surface-card"
          >
            <Skeleton className="aspect-[16/9] rounded-none" />
            <div className="flex flex-col gap-2 p-5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-5 w-56" />
              <Skeleton className="h-4 w-40" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function EventsPage() {
  usePageTitle("Live events");
  const [params, setParams] = useSearchParams();
  const page = readPage(params);

  const query = useQuery({
    queryKey: eventKeys.list(page),
    queryFn: () => listEvents({ page, limit: EVENTS_PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  const goTo = (next) => {
    setParams(next === 1 ? {} : { page: String(next) });
    window.scrollTo?.({ top: 0 });
  };

  const events = query.data?.events ?? [];
  const pagination = query.data?.pagination;
  const first = pagination ? (pagination.page - 1) * pagination.limit + 1 : 0;
  const last = pagination ? first + events.length - 1 : 0;

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-1.5">
        <h1 className="text-balance font-headline text-display-lg-mobile text-on-surface md:text-display-lg">
          Live events
        </h1>
        <p className="max-w-prose text-pretty font-body text-body-md text-on-surface-variant">
          Pick your exact seat. Every seat hold is exclusive: two people can
          never buy the same seat.
        </p>
      </section>

      {query.isPending ? (
        <EventsSkeleton />
      ) : query.isError && !query.data ? (
        <ErrorState
          title="We couldn't load the events"
          code={query.error.code}
          actions={<Button onClick={() => query.refetch()}>Try again</Button>}
        >
          {query.error.message}
        </ErrorState>
      ) : events.length === 0 ? (
        <ErrorState
          icon="event_busy"
          tone="neutral"
          title={page > 1 ? "No events on this page" : "No events on sale yet"}
          actions={
            page > 1 ? (
              <Button variant="secondary" onClick={() => goTo(1)}>
                Back to page 1
              </Button>
            ) : null
          }
        >
          {page > 1
            ? "This page is past the last event."
            : "Published events appear here as soon as an organizer publishes them."}
        </ErrorState>
      ) : (
        <>
          <p
            className="font-body text-body-sm text-on-surface-variant"
            aria-live="polite"
          >
            Showing{" "}
            <span className="font-mono text-mono-sm text-on-surface">
              {first}–{last}
            </span>{" "}
            of{" "}
            <span className="font-mono text-mono-sm text-on-surface">
              {pagination.total}
            </span>{" "}
            {pagination.total === 1 ? "event" : "events"}
          </p>
          <ul
            aria-label="Event listings"
            className={`grid grid-cols-1 items-stretch gap-6 md:grid-cols-2 lg:grid-cols-3 ${
              query.isPlaceholderData ? "opacity-60" : ""
            }`}
          >
            {events.map((event) => (
              <li key={event.id} className="h-full">
                <EventCard event={event} />
              </li>
            ))}
          </ul>
          <Pagination
            pagination={pagination}
            onPageChange={goTo}
            label="Events pages"
          />
        </>
      )}
    </div>
  );
}
