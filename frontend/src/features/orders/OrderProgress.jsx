import Icon from "../../components/Icon.jsx";
import Spinner from "../../components/Spinner.jsx";

// Seats held > Payment pending > Confirmed
export default function OrderProgress() {
  return (
    <nav
      aria-label="Order progress"
      className="border-b border-outline-variant pb-6"
    >
      <ol className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
        <li className="inline-flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary text-on-primary">
            <Icon name="check" size={14} />
          </span>
          <span className="font-label text-label-lg text-on-surface">
            Seats held<span className="sr-only"> (done)</span>
          </span>
        </li>
        <li
          aria-hidden="true"
          className="font-mono text-mono-sm text-on-surface-variant"
        >
          &gt;
        </li>
        <li
          aria-current="step"
          className="inline-flex items-center gap-2 rounded border border-primary bg-primary-container px-3 py-1.5 text-on-primary-container"
        >
          <Spinner />
          <span className="font-label text-label-lg">Payment pending</span>
        </li>
        <li
          aria-hidden="true"
          className="font-mono text-mono-sm text-on-surface-variant"
        >
          &gt;
        </li>
        <li className="inline-flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-outline-variant bg-surface-muted font-mono text-mono-sm text-on-surface-variant">
            3
          </span>
          <span className="font-label text-label-lg text-on-surface-variant">
            Confirmed
          </span>
        </li>
      </ol>
    </nav>
  );
}
