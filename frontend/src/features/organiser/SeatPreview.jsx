import Card from "../../components/Card.jsx";
import { formatMoney } from "../../lib/money.js";
import {
  LIMITS,
  parsePrice,
  rowLabel,
  sectionSeatCount,
  totalSeatCount,
} from "../../lib/eventForm.js";

const CELL = 8; // px per seat, matches background-size in index.css

// Live preview of the layout the organiser is typing (rows are labelled
// A, B ... like the backend will create them).
export default function SeatPreview({ sections, currency }) {
  const total = totalSeatCount(sections);
  const tooMany = total > LIMITS.seatsMax;
  return (
    <Card
      as="aside"
      aria-label="Seat map preview"
      className="flex flex-col gap-5 p-6 lg:sticky lg:top-24"
    >
      <header className="flex items-center justify-between gap-2 border-b border-outline-variant pb-4">
        <div>
          <h2 className="font-headline text-headline-md text-on-surface">
            Live seat map preview
          </h2>
          <p className="font-body text-body-sm text-on-surface-variant">
            Updates as you change the sections
          </p>
        </div>
        <span
          aria-live="polite"
          className={`rounded-sm px-2.5 py-1 font-mono text-mono-sm ${
            tooMany
              ? "bg-error-container text-on-error-container"
              : "bg-primary-container text-on-primary-container"
          }`}
        >
          {total.toLocaleString("en-US")} seats
        </span>
      </header>
      <div className="flex h-7 w-full items-center justify-center rounded-sm border border-outline-variant bg-surface-muted">
        <span className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-variant">
          Stage
        </span>
      </div>
      {tooMany ? (
        <p className="font-body text-body-sm text-error">
          {total.toLocaleString("en-US")} seats is over the limit of{" "}
          {LIMITS.seatsMax.toLocaleString("en-US")}.
        </p>
      ) : (
        <div className="flex max-h-[60vh] flex-col gap-5 overflow-auto">
          {sections.map((section, i) => {
            const count = sectionSeatCount(section);
            const rows = Number(section.rows);
            const per = Number(section.seatsPerRow);
            const price = parsePrice(section.price, currency);
            return (
              <section key={i} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-label text-label-lg text-on-surface">
                    {section.name.trim() || `Section ${i + 1}`}
                  </h3>
                  <span className="font-mono text-mono-sm text-on-surface-variant">
                    {count > 0
                      ? `${rows === 1 ? "Row A" : `Rows A–${rowLabel(rows - 1)}`} · ${count} seats`
                      : "No seats yet"}
                    {price !== null && ` · ${formatMoney(price, currency)}`}
                  </span>
                </div>
                {count > 0 && (
                  <div className="overflow-x-auto">
                    <div
                      aria-hidden="true"
                      className="seat-preview-grid mx-auto"
                      style={{ width: per * CELL, height: rows * CELL }}
                    />
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </Card>
  );
}
