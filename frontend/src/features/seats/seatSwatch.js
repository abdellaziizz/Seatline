// The same swatches as the seat buttons: each state has its own ICON, so the
// status never depends on color alone.
export const SEAT_SWATCH = {
  available: {
    box: "bg-surface-card border-primary text-primary",
    icon: "radio_button_unchecked",
  },
  selected: { box: "bg-primary border-primary text-on-primary", icon: "check" },
  mine: {
    box: "bg-primary-container border-primary text-on-primary-container",
    icon: "lock",
  },
  held: {
    box: "bg-seat-held border-seat-held text-on-seat-held",
    icon: "schedule",
  },
  sold: {
    box: "seat-sold-pattern bg-seat-sold border-seat-sold text-on-seat-sold",
    icon: "close",
  },
};
