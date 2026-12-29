import Card from "./Card.jsx";
import Icon from "./Icon.jsx";

// The error_states cards from the design, as ONE reusable component.
// `code` shows the real API code (e.g. HOLD_NOT_VALID), never an invented one.
const TONES = {
  held: "bg-seat-held-container border-seat-held text-on-seat-held-container",
  error: "bg-error-container border-error text-error",
  neutral: "bg-surface-muted border-outline-variant text-on-surface-variant",
};

export default function ErrorState({
  icon = "error",
  tone = "error",
  code,
  title,
  children,
  actions,
  aside,
  headingLevel = 2,
  className = "",
}) {
  const Heading = `h${headingLevel}`;
  return (
    <Card
      as="article"
      className={`flex h-full flex-col gap-5 p-6 ${className}`}
    >
      <div className="flex items-start gap-4">
        <span
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded border ${TONES[tone]}`}
        >
          <Icon name={icon} size={22} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          {code && (
            <span className="font-mono text-mono-sm text-on-surface-variant">
              {code}
            </span>
          )}
          <Heading className="font-headline text-headline-md text-on-surface">
            {title}
          </Heading>
          {children && (
            <div className="text-pretty font-body text-body-sm text-on-surface-variant">
              {children}
            </div>
          )}
        </div>
      </div>
      {(actions || aside) && (
        <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
          <div>{aside}</div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {actions}
          </div>
        </footer>
      )}
    </Card>
  );
}
