import { memo, useId, useRef, useState } from "react";
import Icon from "../../components/Icon.jsx";
import { formatMoney } from "../../lib/money.js";
import { SECTION_TABS_THRESHOLD, seatLongLabel } from "../../lib/seats.js";
import { SEAT_SWATCH } from "./seatSwatch.js";

const STATE_TEXT = {
  available: "available",
  selected: "selected",
  mine: "held by you",
  held: "held by someone else",
  sold: "sold",
};

const SEAT_BASE =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border font-mono text-mono-sm transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-surface-card";

// One seat. memo + primitive props: polling every 5 s or a click re-renders
// only the seats whose state changed (TanStack keeps unchanged seat objects
// by reference), which keeps 5,000-seat maps fast.
// Keyboard: roving tabindex. Only one seat per section is in the Tab order;
// the arrow keys move between seats (see SectionBlock). Sold and held seats
// stay focusable (aria-disabled, not disabled), so a screen reader can
// still find them and hear why they can't be chosen.
const Seat = memo(function Seat({
  seat,
  state,
  currency,
  onToggle,
  tabbable,
  hintId,
}) {
  const selectable = state === "available" || state === "selected";
  return (
    <button
      type="button"
      data-seat-id={seat.seat_id}
      aria-label={`${seatLongLabel(seat)}, ${formatMoney(seat.price_minor, currency)}, ${STATE_TEXT[state]}`}
      aria-pressed={selectable ? state === "selected" : undefined}
      aria-disabled={selectable ? undefined : true}
      tabIndex={tabbable ? 0 : -1}
      aria-describedby={tabbable ? hintId : undefined}
      onClick={() => selectable && onToggle(seat.seat_id)}
      className={`${SEAT_BASE} ${SEAT_SWATCH[state].box} ${
        selectable ? "cursor-pointer" : "cursor-not-allowed"
      } ${state === "available" ? "hover:bg-primary-container" : ""}`}
    >
      {state === "available" ? (
        <span aria-hidden="true">{seat.number}</span>
      ) : (
        <Icon name={SEAT_SWATCH[state].icon} size={15} />
      )}
    </button>
  );
});

const SEAT_SELECTOR = "button[data-seat-id]";
const seatsOf = (row) => (row ? [...row.querySelectorAll(SEAT_SELECTOR)] : []);

// Arrow keys inside one section: left/right along the row, up/down to the
// same position in the next row (or its last seat), Home/End for the row.
const targetSeat = (key, button, grid) => {
  const row = button.closest("[role=group]");
  const rows = [...grid.querySelectorAll("[role=group]")];
  const seats = seatsOf(row);
  const index = seats.indexOf(button);
  const nearIn = (otherRow) => {
    const other = seatsOf(otherRow);
    return other[Math.min(index, other.length - 1)];
  };
  const rowIndex = rows.indexOf(row);
  switch (key) {
    case "ArrowRight":
      return seats[index + 1];
    case "ArrowLeft":
      return seats[index - 1];
    case "ArrowDown":
      return nearIn(rows[rowIndex + 1]);
    case "ArrowUp":
      return nearIn(rows[rowIndex - 1]);
    case "Home":
      return seats[0];
    case "End":
      return seats.at(-1);
    default:
      return undefined;
  }
};

const seatState = (seat, selectedIds, mineIds) => {
  if (selectedIds.has(seat.seat_id)) return "selected";
  if (mineIds.has(seat.seat_id)) return "mine";
  if (seat.status === "available") return "available";
  return seat.status === "sold" ? "sold" : "held";
};

const priceLabel = (section, currency) =>
  section.priceMin === section.priceMax
    ? formatMoney(section.priceMin, currency)
    : `${formatMoney(section.priceMin, currency)}–${formatMoney(section.priceMax, currency)}`;

function SectionBlock({
  section,
  currency,
  selectedIds,
  mineIds,
  onToggle,
  headingId,
}) {
  const gridRef = useRef(null);
  const [focusedId, setFocusedId] = useState(null);
  const seatIds = section.rows.flatMap((row) =>
    row.seats.map((seat) => seat.seat_id),
  );
  // The seat in the Tab order: the last one focused, else the first free one.
  const firstFree = section.rows
    .flatMap((row) => row.seats)
    .find((seat) => seatState(seat, selectedIds, mineIds) === "available");
  const tabbableId = seatIds.includes(focusedId)
    ? focusedId
    : (firstFree?.seat_id ?? seatIds[0]);

  const onKeyDown = (event) => {
    const button = event.target.closest?.(SEAT_SELECTOR);
    if (!button) return;
    const next = targetSeat(event.key, button, gridRef.current);
    if (!next) return;
    event.preventDefault();
    next.focus();
  };
  const onFocus = (event) => {
    const id = Number(event.target.dataset?.seatId);
    if (Number.isInteger(id)) setFocusedId(id);
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-outline-variant pb-2">
        <h3 id={headingId} className="font-title text-title-md text-on-surface">
          {section.name}{" "}
          <span className="font-mono text-mono-md text-on-surface-variant">
            · {priceLabel(section, currency)}
          </span>
        </h3>
        <span className="font-mono text-mono-sm text-on-surface-variant">
          {section.rowLabel} · {section.total} seats · {section.available}{" "}
          available
        </span>
      </header>
      <p id={`${headingId}-keys`} className="sr-only">
        Use the arrow keys to move between seats, and Enter or Space to choose
        one.
      </p>
      <div className="overflow-x-auto pb-2">
        <div
          ref={gridRef}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
          className="mx-auto flex w-max flex-col gap-1.5"
        >
          {section.rows.map((row) => (
            <div
              key={row.name}
              role="group"
              aria-label={`${section.name}, row ${row.name}`}
              className="flex items-center gap-1.5"
            >
              <span
                aria-hidden="true"
                className="w-7 shrink-0 text-center font-mono text-mono-sm text-on-surface-variant"
              >
                {row.name}
              </span>
              {row.seats.map((seat) => (
                <Seat
                  key={seat.seat_id}
                  seat={seat}
                  state={seatState(seat, selectedIds, mineIds)}
                  currency={currency}
                  onToggle={onToggle}
                  tabbable={seat.seat_id === tabbableId}
                  hintId={`${headingId}-keys`}
                />
              ))}
              <span
                aria-hidden="true"
                className="w-7 shrink-0 text-center font-mono text-mono-sm text-on-surface-variant"
              >
                {row.name}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// Real sections from the API, one block each (no fixed A-J grid). Above
// SECTION_TABS_THRESHOLD seats, one section at a time behind tabs.
export default function SeatMap({
  sections,
  totalSeats,
  currency,
  selectedIds,
  mineIds,
  onToggle,
}) {
  const baseId = useId();
  const useTabs = totalSeats > SECTION_TABS_THRESHOLD && sections.length > 1;
  const [activeName, setActiveName] = useState(sections[0]?.name);
  const active = sections.find((s) => s.name === activeName) ?? sections[0];

  const blockProps = { currency, selectedIds, mineIds, onToggle };

  if (!useTabs) {
    return (
      <div className="flex flex-col gap-8">
        {sections.map((section, i) => (
          <SectionBlock
            key={section.name}
            section={section}
            headingId={`${baseId}-s${i}`}
            {...blockProps}
          />
        ))}
      </div>
    );
  }

  const onTabKey = (event, index) => {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const nextIndex = (index + step + sections.length) % sections.length;
    setActiveName(sections[nextIndex].name);
    document.getElementById(`${baseId}-tab-${nextIndex}`)?.focus();
  };

  return (
    <div className="flex flex-col gap-5">
      <div
        role="tablist"
        aria-label="Sections"
        className="flex flex-wrap gap-2 border-b border-outline-variant pb-3"
      >
        {sections.map((section, i) => {
          const selected = section.name === active.name;
          return (
            <button
              key={section.name}
              id={`${baseId}-tab-${i}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${baseId}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveName(section.name)}
              onKeyDown={(event) => onTabKey(event, i)}
              className={`rounded px-3.5 py-2 font-label text-label-lg transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                selected
                  ? "bg-primary-container text-on-primary-container"
                  : "text-on-surface-variant hover:bg-surface-muted hover:text-on-surface"
              }`}
            >
              {section.name}{" "}
              <span className="font-mono text-mono-sm">
                ({section.available})
              </span>
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${sections.indexOf(active)}`}
      >
        <SectionBlock
          section={active}
          headingId={`${baseId}-active`}
          {...blockProps}
        />
      </div>
    </div>
  );
}
