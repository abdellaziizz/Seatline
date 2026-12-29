import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  MY_EVENTS_PAGE_SIZE,
  deleteEvent,
  listMyEvents,
  organiserKeys,
  updateEvent,
} from "../../api/organiser.js";
import usePageTitle from "../../hooks/usePageTitle.js";
import { useToast } from "../../components/Toast.jsx";
import Icon from "../../components/Icon.jsx";
import Alert from "../../components/Alert.jsx";
import Dialog from "../../components/Dialog.jsx";
import Button, { ButtonLink, buttonClasses } from "../../components/Button.jsx";
import ErrorState from "../../components/ErrorState.jsx";
import Pagination from "../../components/Pagination.jsx";
import Skeleton from "../../components/Skeleton.jsx";
import { formatDate } from "../../lib/dates.js";
import { formatMoney } from "../../lib/money.js";
import EventStatusBadge from "./EventStatusBadge.jsx";
import SeatBar from "./SeatBar.jsx";

const SMALL = "!px-3 !py-1.5 !text-label-sm";

// What each confirmation says and does.
const DIALOGS = {
  publish: {
    title: "Publish this event?",
    body: "It appears in the public event list. People can buy seats from the on-sale date.",
    confirm: "Publish",
    tone: "primary",
  },
  cancel: {
    title: "Cancel this event?",
    body: "It disappears from the public event list and nobody can hold or buy seats. Paid orders stay in the buyers' history.",
    confirm: "Cancel event",
    tone: "danger",
  },
  delete: {
    title: "Delete this event?",
    body: "The event and all its seats are removed for good. This can't be undone.",
    confirm: "Delete event",
    tone: "danger",
  },
};

export default function OrganiserDashboardPage() {
  usePageTitle("Organizer dashboard");
  const queryClient = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const pageParam = Number(params.get("page"));
  const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  // { kind: "publish" | "cancel" | "delete" | "deleteBlocked", event }
  const [dialog, setDialog] = useState(null);
  const [dialogError, setDialogError] = useState(null);

  const query = useQuery({
    queryKey: organiserKeys.list(page),
    queryFn: () => listMyEvents({ page, limit: MY_EVENTS_PAGE_SIZE }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: organiserKeys.all });
    queryClient.invalidateQueries({ queryKey: ["events"] }); // public lists
  };
  const close = () => {
    setDialog(null);
    setDialogError(null);
  };

  const setStatus = useMutation({
    mutationFn: updateEvent,
    onSuccess: (event) => {
      toast.show(
        event.status === "published"
          ? `"${event.name}" is published.`
          : `"${event.name}" was cancelled.`,
        { tone: "success" },
      );
      close();
      refreshAll();
    },
    onError: (error) => setDialogError(error.message),
  });

  const remove = useMutation({
    mutationFn: deleteEvent,
    onSuccess: () => {
      toast.show(`"${dialog.event.name}" was deleted.`, { tone: "success" });
      close();
      refreshAll();
    },
    onError: (error) => {
      // Orders reference the event (ON DELETE RESTRICT): it can't be deleted.
      if (error.code === "BAD_REFERENCE") {
        setDialogError(null);
        setDialog((d) => ({ ...d, kind: "deleteBlocked" }));
        return;
      }
      setDialogError(error.message);
    },
  });

  const confirm = () => {
    const { kind, event } = dialog;
    setDialogError(null);
    if (kind === "publish")
      setStatus.mutate({ id: event.id, patch: { status: "published" } });
    if (kind === "cancel" || kind === "deleteBlocked")
      setStatus.mutate({ id: event.id, patch: { status: "cancelled" } });
    if (kind === "delete") remove.mutate(event.id);
  };

  const events = query.data?.events ?? [];
  const blockedCanCancel =
    dialog?.kind === "deleteBlocked" && dialog.event.status !== "cancelled";
  const dialogText =
    dialog?.kind === "deleteBlocked"
      ? {
          title: "This event can't be deleted",
          body: blockedCanCancel
            ? "It already has orders, and they must stay in the buyers' history. Cancel the event instead: it leaves the public list and nobody can buy seats."
            : "It already has orders, and they must stay in the buyers' history. It is already cancelled, so nobody can buy seats.",
          confirm: blockedCanCancel ? "Cancel event" : "OK",
          tone: blockedCanCancel ? "danger" : "primary",
        }
      : dialog && DIALOGS[dialog.kind];

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-display-lg-mobile text-on-surface md:text-display-lg">
            Organizer dashboard
          </h1>
          <p className="font-body text-body-md text-on-surface-variant">
            Live seat counts and revenue from paid orders, for all your events.
          </p>
        </div>
        <ButtonLink
          to="/organiser/events/new"
          className="self-start sm:self-auto"
        >
          <Icon name="add" />
          Create event
        </ButtonLink>
      </section>

      <ul
        className="flex flex-wrap items-center gap-5"
        aria-label="Seat bar legend"
      >
        <li className="inline-flex items-center gap-2">
          <span className="seat-sold-pattern h-3 w-3 rounded-sm bg-seat-sold" />
          <span className="font-label text-label-sm text-on-surface">Sold</span>
        </li>
        <li className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-sm bg-seat-held" />
          <span className="font-label text-label-sm text-on-surface">Held</span>
        </li>
        <li className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-sm border border-primary bg-surface-card" />
          <span className="font-label text-label-sm text-on-surface">
            Available
          </span>
        </li>
      </ul>

      {query.isPending ? (
        <div role="status" className="flex flex-col gap-3">
          <span className="sr-only">Loading your events…</span>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : query.isError && !query.data ? (
        <ErrorState
          title="We couldn't load your events"
          code={query.error.code}
          actions={<Button onClick={() => query.refetch()}>Try again</Button>}
        >
          {query.error.message}
        </ErrorState>
      ) : events.length === 0 ? (
        <ErrorState
          icon="event_note"
          tone="neutral"
          title={page > 1 ? "No events on this page" : "No events yet"}
          actions={
            <ButtonLink to="/organiser/events/new">Create event</ButtonLink>
          }
        >
          New events start as drafts. Publish one when it is ready.
        </ErrorState>
      ) : (
        <>
          <section
            aria-label="My events"
            className={`overflow-hidden rounded border border-outline-variant bg-surface-card ${query.isPlaceholderData ? "opacity-60" : ""}`}
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-outline-variant bg-surface">
                    {[
                      "Event",
                      "Date",
                      "Seats (Sold / Held / Available)",
                      "Revenue",
                      "Actions",
                    ].map((h, i) => (
                      <th
                        key={h}
                        scope="col"
                        className={`px-6 py-3.5 font-label text-label-sm text-on-surface-variant ${i >= 3 ? "text-right" : ""}`}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {events.map((event) => (
                    <tr
                      key={event.id}
                      className="transition-colors duration-state-change hover:bg-surface"
                    >
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1">
                          <span className="font-title text-title-md text-on-surface">
                            {event.name}
                          </span>
                          <span className="font-body text-body-sm text-on-surface-variant">
                            {event.venue_name}
                          </span>
                          <span>
                            <EventStatusBadge status={event.status} />
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 font-mono text-mono-sm text-on-surface">
                        {formatDate(event.starts_at)}
                      </td>
                      <td className="px-6 py-4">
                        <SeatBar
                          sold={event.seats_sold}
                          held={event.seats_held}
                          available={event.seats_available}
                          total={event.seats_total}
                        />
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex flex-col items-end gap-0.5">
                          <span className="font-mono text-mono-md text-on-surface">
                            {formatMoney(event.revenue_minor, event.currency)}
                          </span>
                          <span className="font-body text-body-sm text-on-surface-variant">
                            {event.paid_orders} paid{" "}
                            {event.paid_orders === 1 ? "order" : "orders"}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          <Link
                            to={`/organiser/events/${event.id}/edit`}
                            aria-label={`Edit ${event.name}`}
                            className={buttonClasses({
                              variant: "secondary",
                              size: "sm",
                              className: SMALL,
                            })}
                          >
                            Edit
                          </Link>
                          {event.status === "draft" && (
                            <Button
                              size="sm"
                              variant="secondary"
                              className={SMALL}
                              aria-label={`Publish ${event.name}`}
                              onClick={() =>
                                setDialog({ kind: "publish", event })
                              }
                            >
                              Publish
                            </Button>
                          )}
                          {event.status !== "cancelled" && (
                            <Button
                              size="sm"
                              variant="secondary"
                              className={SMALL}
                              aria-label={`Cancel ${event.name}`}
                              onClick={() =>
                                setDialog({ kind: "cancel", event })
                              }
                            >
                              Cancel
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="secondary"
                            className={`${SMALL} !text-error hover:!border-error`}
                            aria-label={`Delete ${event.name}`}
                            onClick={() => setDialog({ kind: "delete", event })}
                          >
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <Pagination
            pagination={query.data.pagination}
            onPageChange={(next) =>
              setParams(next === 1 ? {} : { page: String(next) })
            }
            label="Event pages"
          />
        </>
      )}

      <Dialog
        open={Boolean(dialog)}
        title={dialogText?.title}
        confirmLabel={dialogText?.confirm}
        cancelLabel={dialog?.kind === "deleteBlocked" ? "Close" : "Keep it"}
        tone={dialogText?.tone}
        loading={setStatus.isPending || remove.isPending}
        onConfirm={
          dialog?.kind === "deleteBlocked" && !blockedCanCancel
            ? close
            : confirm
        }
        onClose={close}
      >
        <div className="flex flex-col gap-3">
          {dialog && (
            <p className="font-label text-label-lg text-on-surface">
              {dialog.event.name}
            </p>
          )}
          <p>{dialogText?.body}</p>
          {dialog?.kind === "deleteBlocked" && (
            <p className="font-mono text-mono-sm">BAD_REFERENCE</p>
          )}
          {dialogError && <Alert>{dialogError}</Alert>}
        </div>
      </Dialog>
    </div>
  );
}
