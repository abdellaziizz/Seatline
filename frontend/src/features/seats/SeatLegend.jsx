import Icon from "../../components/Icon.jsx";
import { SEAT_SWATCH } from "./seatSwatch.js";

const LABELS = {
  available: "Available",
  selected: "Selected by me",
  mine: "Held by you",
  held: "Held by someone else",
  sold: "Sold",
};

export default function SeatLegend({
  states = ["available", "selected", "held", "sold"],
  className = "",
}) {
  return (
    <ul className={`flex flex-wrap items-center gap-x-5 gap-y-2 ${className}`}>
      {states.map((state) => (
        <li key={state} className="inline-flex items-center gap-2">
          <span
            className={`inline-flex h-6 w-6 items-center justify-center rounded-sm border-2 ${SEAT_SWATCH[state].box}`}
          >
            <Icon name={SEAT_SWATCH[state].icon} size={14} />
          </span>
          <span className="font-label text-label-sm text-on-surface">
            {LABELS[state]}
          </span>
        </li>
      ))}
    </ul>
  );
}
