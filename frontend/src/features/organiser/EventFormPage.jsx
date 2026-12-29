import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createEvent,
  getMyEvent,
  organiserKeys,
  updateEvent,
} from "../../api/organiser.js";
import usePageTitle from "../../hooks/usePageTitle.js";
import { useToast } from "../../components/Toast.jsx";
import Card from "../../components/Card.jsx";
import Icon from "../../components/Icon.jsx";
import Field from "../../components/Field.jsx";
import Alert from "../../components/Alert.jsx";
import Button, { ButtonLink } from "../../components/Button.jsx";
import ErrorState from "../../components/ErrorState.jsx";
import { PageSkeleton } from "../../components/Skeleton.jsx";
import { viewerTimeZoneName } from "../../lib/dates.js";
import { formatMoney } from "../../lib/money.js";
import {
  LIMITS,
  emptySection,
  eventToForm,
  hasErrors,
  parsePrice,
  sectionSeatCount,
  toCreateBody,
  toPatchBody,
  totalSeatCount,
  validateEventForm,
} from "../../lib/eventForm.js";
import EventStatusBadge from "./EventStatusBadge.jsx";
import SeatPreview from "./SeatPreview.jsx";

const NEW_EVENT = {
  name: "",
  description: "",
  venueName: "",
  currency: "EGP",
  startsAt: "",
  onSaleAt: "",
  sections: [emptySection()],
};

const NO_ERRORS = { errors: {}, sectionErrors: [], formError: null };

const focusFirstError = () =>
  window.requestAnimationFrame(() =>
    document.querySelector("form [aria-invalid='true']")?.focus(),
  );

function SectionEditor({
  index,
  section,
  errors = {},
  currency,
  canRemove,
  onChange,
  onRemove,
}) {
  const set = (field) => (event) => onChange(index, field, event.target.value);
  return (
    <fieldset className="flex flex-col gap-4 rounded border border-outline-variant bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <legend className="font-label text-label-lg text-on-surface">
          Section {index + 1}
        </legend>
        {canRemove && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onRemove(index)}
            aria-label={`Remove section ${index + 1}`}
          >
            <Icon name="delete" size={18} />
            Remove
          </Button>
        )}
      </div>
      <Field
        label="Section name"
        value={section.name}
        onChange={set("name")}
        error={errors.name}
        maxLength={LIMITS.sectionNameMax}
        placeholder="VIP"
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field
          label={`Rows (1–${LIMITS.rowsMax})`}
          inputMode="numeric"
          value={section.rows}
          onChange={set("rows")}
          error={errors.rows}
          inputClassName="font-mono"
        />
        <Field
          label={`Seats per row (1–${LIMITS.seatsPerRowMax})`}
          inputMode="numeric"
          value={section.seatsPerRow}
          onChange={set("seatsPerRow")}
          error={errors.seatsPerRow}
          inputClassName="font-mono"
        />
        <Field
          label={`Price (${currency || "…"})`}
          inputMode="decimal"
          value={section.price}
          onChange={set("price")}
          error={errors.price}
          placeholder="150.00"
          inputClassName="font-mono"
        />
      </div>
      <p className="font-mono text-mono-sm text-on-surface-variant">
        {sectionSeatCount(section)} seats
      </p>
    </fieldset>
  );
}

function ReadOnlySections({ sections, currency }) {
  return (
    <div className="flex flex-col gap-3">
      <Alert tone="info" role="note">
        Seats and prices can't be changed after an event is created.
      </Alert>
      <div className="overflow-x-auto rounded border border-outline-variant">
        <table className="w-full min-w-[480px] text-left">
          <thead>
            <tr className="border-b border-outline-variant bg-surface">
              {["Section", "Rows", "Seats per row", "Price"].map((h) => (
                <th
                  key={h}
                  scope="col"
                  className="px-4 py-2.5 font-label text-label-sm text-on-surface-variant"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {sections.map((section) => (
              <tr key={section.name}>
                <td className="px-4 py-2.5 font-label text-label-lg text-on-surface">
                  {section.name}
                </td>
                <td className="px-4 py-2.5 font-mono text-mono-md text-on-surface">
                  {section.rows}
                </td>
                <td className="px-4 py-2.5 font-mono text-mono-md text-on-surface">
                  {section.seatsPerRow}
                </td>
                <td className="px-4 py-2.5 font-mono text-mono-md text-on-surface">
                  {formatMoney(parsePrice(section.price, currency), currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EventForm({ mode, initial, event }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [values, setValues] = useState(initial);
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState(null);
  const isEdit = mode === "edit";

  const validation = submitted
    ? validateEventForm(values, { mode })
    : NO_ERRORS;
  const { errors, sectionErrors, formError } = validation;

  const done = (message) => {
    queryClient.invalidateQueries({ queryKey: organiserKeys.all });
    queryClient.invalidateQueries({ queryKey: ["events"] });
    toast.show(message, { tone: "success" });
    navigate("/organiser");
  };

  const save = useMutation({
    mutationFn: (body) =>
      isEdit ? updateEvent({ id: event.id, patch: body }) : createEvent(body),
    onSuccess: (saved) =>
      done(
        isEdit
          ? `"${saved.name}" was saved.`
          : `"${saved.name}" was created as a draft. Publish it when it is ready.`,
      ),
  });

  const set = (field) => (e) => {
    const value =
      field === "currency" ? e.target.value.toUpperCase() : e.target.value;
    setValues((v) => ({ ...v, [field]: value }));
  };
  const setSection = (index, field, value) =>
    setValues((v) => ({
      ...v,
      sections: v.sections.map((s, i) =>
        i === index ? { ...s, [field]: value } : s,
      ),
    }));
  const addSection = () =>
    setValues((v) => ({ ...v, sections: [...v.sections, emptySection()] }));
  const removeSection = (index) =>
    setValues((v) => ({
      ...v,
      sections: v.sections.filter((_, i) => i !== index),
    }));

  const onSubmit = (e) => {
    e.preventDefault();
    setSubmitted(true);
    setNotice(null);
    const result = validateEventForm(values, { mode });
    if (hasErrors(result)) {
      focusFirstError();
      return;
    }
    if (isEdit) {
      const patch = toPatchBody(initial, values);
      if (Object.keys(patch).length === 0) {
        setNotice("Nothing changed.");
        return;
      }
      save.mutate(patch);
    } else {
      save.mutate(toCreateBody(values));
    }
  };

  const total = totalSeatCount(values.sections);
  const zone = viewerTimeZoneName();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link
          to="/organiser"
          className="inline-flex w-fit items-center gap-1.5 rounded font-label text-label-sm text-on-surface-variant hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Icon name="arrow_back" size={16} />
          Back to Organizer dashboard
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-headline text-display-lg-mobile text-on-surface md:text-display-lg">
            {isEdit ? "Edit event" : "Create event"}
          </h1>
          {isEdit && <EventStatusBadge status={event.status} />}
        </div>
        {!isEdit && (
          <p className="font-body text-body-md text-on-surface-variant">
            New events are saved as drafts. Publish from the dashboard when it
            is ready.
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <Card
          as="form"
          noValidate
          onSubmit={onSubmit}
          aria-label={isEdit ? "Edit event" : "Create event"}
          className="flex flex-col gap-6 p-6 md:p-8 lg:col-span-7"
        >
          {save.error && (
            <Alert title="The event was not saved">{save.error.message}</Alert>
          )}
          {formError && <Alert>{formError}</Alert>}
          {notice && (
            <Alert tone="info" role="status">
              {notice}
            </Alert>
          )}

          <Field
            label="Event name"
            value={values.name}
            onChange={set("name")}
            error={errors.name}
            maxLength={LIMITS.nameMax}
          />
          <Field
            label="Description"
            multiline
            rows={4}
            value={values.description}
            onChange={set("description")}
            error={errors.description}
            hint="Optional."
            maxLength={LIMITS.descriptionMax}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field
              label="Venue"
              className="sm:col-span-2"
              value={values.venueName}
              onChange={set("venueName")}
              error={errors.venueName}
              maxLength={LIMITS.venueMax}
            />
            {isEdit ? (
              <div className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-on-surface">
                  Currency
                </span>
                <span className="rounded border border-outline-variant bg-surface-muted px-3.5 py-2.5 font-mono text-mono-md text-on-surface-variant">
                  {values.currency}
                </span>
                <span className="font-body text-body-sm text-on-surface-variant">
                  Can't be changed.
                </span>
              </div>
            ) : (
              <Field
                label="Currency"
                value={values.currency}
                onChange={set("currency")}
                error={errors.currency}
                maxLength={3}
                autoCapitalize="characters"
                inputClassName="font-mono uppercase"
                hint="3-letter code."
              />
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Starts at"
              type="datetime-local"
              value={values.startsAt}
              onChange={set("startsAt")}
              error={errors.startsAt}
              hint={`Your time zone: ${zone}.`}
              inputClassName="font-mono"
            />
            <Field
              label="Tickets on sale from"
              type="datetime-local"
              value={values.onSaleAt}
              onChange={set("onSaleAt")}
              error={errors.onSaleAt}
              hint="Must be before the start."
              inputClassName="font-mono"
            />
          </div>

          <section className="flex flex-col gap-4 border-t border-outline-variant pt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-headline text-headline-md text-on-surface">
                Sections
              </h2>
              <span
                className={`font-mono text-mono-sm ${total > LIMITS.seatsMax ? "text-error" : "text-on-surface-variant"}`}
              >
                {total.toLocaleString("en-US")} of{" "}
                {LIMITS.seatsMax.toLocaleString("en-US")} seats
              </span>
            </div>
            {isEdit ? (
              <ReadOnlySections
                sections={values.sections}
                currency={values.currency}
              />
            ) : (
              <>
                {values.sections.map((section, i) => (
                  <SectionEditor
                    key={i}
                    index={i}
                    section={section}
                    errors={sectionErrors[i]}
                    currency={values.currency}
                    canRemove={values.sections.length > LIMITS.sectionsMin}
                    onChange={setSection}
                    onRemove={removeSection}
                  />
                ))}
                <Button
                  variant="secondary"
                  className="self-start"
                  onClick={addSection}
                  disabled={values.sections.length >= LIMITS.sectionsMax}
                >
                  <Icon name="add" size={18} />
                  Add section
                </Button>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {LIMITS.sectionsMin} to {LIMITS.sectionsMax} sections, names
                  must be different. Seats and prices can't be changed later.
                </p>
              </>
            )}
          </section>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-outline-variant pt-4">
            <ButtonLink variant="secondary" to="/organiser">
              Cancel
            </ButtonLink>
            <Button type="submit" loading={save.isPending}>
              {isEdit ? "Save changes" : "Create draft"}
            </Button>
          </div>
        </Card>
        <div className="lg:col-span-5">
          <SeatPreview sections={values.sections} currency={values.currency} />
        </div>
      </div>
    </div>
  );
}

export function CreateEventPage() {
  usePageTitle("Create event");
  return <EventForm mode="create" initial={NEW_EVENT} />;
}

export function EditEventPage() {
  usePageTitle("Edit event");
  const { id } = useParams();
  const query = useQuery({
    queryKey: organiserKeys.detail(id),
    queryFn: () => getMyEvent(id),
    staleTime: 0,
  });
  if (query.isPending) return <PageSkeleton label="Loading the event" />;
  if (query.isError) {
    const notFound = query.error.status === 404;
    return (
      <div className="mx-auto max-w-xl">
        <ErrorState
          icon={notFound ? "event_busy" : "error"}
          tone={notFound ? "neutral" : "error"}
          code={query.error.code}
          title={notFound ? "Event not found" : "We couldn't load this event"}
          headingLevel={1}
          actions={<ButtonLink to="/organiser">Back to dashboard</ButtonLink>}
        >
          {notFound
            ? "It does not exist, or it belongs to another organizer."
            : query.error.message}
        </ErrorState>
      </div>
    );
  }
  // key: a fresh form (fresh initial values) per event
  return (
    <EventForm
      key={query.data.id}
      mode="edit"
      initial={eventToForm(query.data)}
      event={query.data}
    />
  );
}
