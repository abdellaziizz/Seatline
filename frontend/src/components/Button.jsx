import { Link } from "react-router";
import Spinner from "./Spinner.jsx";

const BASE =
  "inline-flex items-center justify-center gap-2 rounded font-label text-label-lg transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed aria-disabled:cursor-not-allowed";

const VARIANTS = {
  primary:
    "bg-primary text-on-primary hover:bg-primary-hover disabled:bg-seat-sold-container disabled:text-on-seat-sold-container disabled:border disabled:border-outline-variant",
  secondary:
    "bg-surface-card text-on-surface border border-outline-variant hover:border-outline disabled:text-on-seat-sold-container",
  ghost:
    "text-on-surface-variant hover:text-on-surface hover:bg-surface-muted disabled:text-on-seat-sold-container",
  danger:
    "bg-error text-on-error hover:opacity-90 disabled:bg-seat-sold-container disabled:text-on-seat-sold-container",
};

const SIZES = {
  md: "px-5 py-2.5",
  sm: "px-3.5 py-2",
};

export const buttonClasses = ({
  variant = "primary",
  size = "md",
  block = false,
  className = "",
} = {}) =>
  `${BASE} ${VARIANTS[variant]} ${SIZES[size]} ${block ? "w-full" : ""} ${className}`;

// loading: keeps the button's width, shows a spinner, blocks double clicks.
export default function Button({
  variant,
  size,
  block,
  className,
  loading = false,
  disabled = false,
  type = "button",
  children,
  ...rest
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, block, className })}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function ButtonLink({
  variant,
  size,
  block,
  className,
  to,
  children,
  ...rest
}) {
  return (
    <Link
      to={to}
      className={buttonClasses({ variant, size, block, className })}
      {...rest}
    >
      {children}
    </Link>
  );
}
