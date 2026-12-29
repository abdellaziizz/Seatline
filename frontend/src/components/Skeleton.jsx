// Loading placeholder. Pulses only when the user allows motion.
export default function Skeleton({ className = "" }) {
  return (
    <div
      aria-hidden="true"
      className={`rounded bg-surface-muted motion-safe:animate-pulse ${className}`}
    />
  );
}

// A whole-page loading state with a label for screen readers.
export function PageSkeleton({ label = "Loading" }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-4">
      <span className="sr-only">{label}…</span>
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-5 w-96 max-w-full" />
      <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-3">
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
      </div>
    </div>
  );
}
