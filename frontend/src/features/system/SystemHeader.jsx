import { NavLink } from "react-router";

const VIEWS = [
  { to: "/system", label: "Dashboard", end: true },
  { to: "/system/demo", label: "Concurrency demo" },
  { to: "/system/how-it-works", label: "How it works" },
];

// Title + the three system views as tabs (the design's segmented control).
export default function SystemHeader({ title, badge, children }) {
  return (
    <section className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-headline text-display-lg-mobile text-on-surface md:text-display-lg">
            {title}
          </h1>
          {badge}
        </div>
        <p className="max-w-prose font-body text-body-md text-on-surface-variant">
          {children}
        </p>
      </div>
      <nav
        aria-label="System views"
        className="inline-flex flex-wrap items-center gap-1 self-start rounded border border-outline-variant bg-surface-muted p-1 lg:self-auto"
      >
        {VIEWS.map((view) => (
          <NavLink
            key={view.to}
            to={view.to}
            end={view.end}
            className={({ isActive }) =>
              `rounded-sm border px-3.5 py-1.5 font-label text-label-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isActive
                  ? "border-outline-variant bg-surface-card text-on-surface"
                  : "border-transparent text-on-surface-variant hover:text-on-surface"
              }`
            }
          >
            {view.label}
          </NavLink>
        ))}
      </nav>
    </section>
  );
}
