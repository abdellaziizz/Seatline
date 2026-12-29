// Sold / held / available as one bar. The numbers are always written next to
// it, and the bar has a text label: never color alone.
export default function SeatBar({ sold, held, available, total }) {
  const pct = (n) => (total > 0 ? `${(n / total) * 100}%` : "0%");
  return (
    <div className="flex w-60 flex-col gap-1.5">
      <div className="flex items-center justify-between font-mono text-mono-sm text-on-surface-variant">
        <span>
          {sold} / {held} / {available}
        </span>
        <span>{total} total</span>
      </div>
      <div
        role="img"
        aria-label={`${sold} sold, ${held} held, ${available} available, of ${total}`}
        className={`flex h-2.5 w-full overflow-hidden rounded-sm border bg-surface-card ${available > 0 ? "border-primary" : "border-seat-sold"}`}
      >
        <span
          className="seat-sold-pattern h-full bg-seat-sold"
          style={{ width: pct(sold) }}
        />
        <span className="h-full bg-seat-held" style={{ width: pct(held) }} />
      </div>
    </div>
  );
}
