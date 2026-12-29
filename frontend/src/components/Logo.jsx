import { Link } from "react-router";

// Brand logo from docs/design/logo (not the four-squares mark in the Stitch
// files). Both images are in the page and CSS shows the right one, so the
// logo is correct on the first paint (the theme class is set before React).
// "dark:hidden" switches DISPLAY, not a color, so the theme rule allows it.
export default function Logo({ className = "h-8" }) {
  return (
    <Link
      to="/"
      aria-label="Seatline home"
      className="inline-flex shrink-0 items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <img
        src="/seatline-logo.svg"
        alt=""
        width="235"
        height="64"
        className={`w-auto dark:hidden ${className}`}
      />
      <img
        src="/seatline-logo-white.svg"
        alt=""
        width="235"
        height="64"
        className={`hidden w-auto dark:block ${className}`}
      />
    </Link>
  );
}
