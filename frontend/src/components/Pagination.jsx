import Icon from "./Icon.jsx";

const PAGE_BTN =
  "inline-flex h-10 min-w-10 items-center justify-center rounded border px-3 font-label text-label-lg transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

// Pages to show: first, last, current +-1, with "..." gaps.
export const pageWindow = (page, totalPages) => {
  const pages = new Set([1, totalPages, page - 1, page, page + 1]);
  const sorted = [...pages]
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("gap-" + p);
    out.push(p);
  });
  return out;
};

// Uses the API's pagination object: { page, totalPages, hasNextPage, hasPreviousPage }.
export default function Pagination({
  pagination,
  onPageChange,
  label = "Pagination",
}) {
  if (!pagination || pagination.totalPages <= 1) return null;
  const { page, totalPages, hasNextPage, hasPreviousPage } = pagination;
  return (
    <nav
      aria-label={label}
      className="flex flex-wrap items-center justify-between gap-4 border-t border-outline-variant pt-6"
    >
      <p className="font-body text-body-sm text-on-surface-variant">
        Page <span className="font-label text-on-surface">{page}</span> of{" "}
        <span className="font-label text-on-surface">{totalPages}</span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!hasPreviousPage}
          onClick={() => onPageChange(page - 1)}
          className={`${PAGE_BTN} gap-1 border-outline-variant bg-surface-card text-on-surface hover:border-outline disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-on-seat-sold-container`}
        >
          <Icon name="chevron_left" size={18} />
          Previous
        </button>
        {pageWindow(page, totalPages).map((p) =>
          typeof p === "string" ? (
            <span
              key={p}
              aria-hidden="true"
              className="px-1 text-on-surface-variant"
            >
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPageChange(p)}
              aria-current={p === page ? "page" : undefined}
              aria-label={`Page ${p}`}
              className={`${PAGE_BTN} ${
                p === page
                  ? "border-primary bg-primary text-on-primary"
                  : "border-outline-variant bg-surface-card text-on-surface hover:border-outline"
              }`}
            >
              {p}
            </button>
          ),
        )}
        <button
          type="button"
          disabled={!hasNextPage}
          onClick={() => onPageChange(page + 1)}
          className={`${PAGE_BTN} gap-1 border-outline-variant bg-surface-card text-on-surface hover:border-outline disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-on-seat-sold-container`}
        >
          Next
          <Icon name="chevron_right" size={18} />
        </button>
      </div>
    </nav>
  );
}
