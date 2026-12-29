import { useId, useState } from "react";
import Icon from "./Icon.jsx";

const INPUT =
  "w-full rounded bg-surface-card px-3.5 py-2.5 font-body text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-1";

// A labelled input with an inline error (input-field / input-field-error in
// the design). The error is linked with aria-describedby + aria-invalid.
export default function Field({
  label,
  error,
  hint,
  type = "text",
  labelAside,
  multiline = false,
  className = "",
  inputClassName = "",
  ...inputProps
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const [reveal, setReveal] = useState(false);
  const isPassword = type === "password";
  const Control = multiline ? "textarea" : "input";
  const describedBy = [error ? errorId : null, hint ? hintId : null]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="font-label text-label-lg text-on-surface"
        >
          {label}
        </label>
        {labelAside}
      </div>
      <div className="relative flex items-center">
        <Control
          id={id}
          type={multiline ? undefined : isPassword && reveal ? "text" : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={`${INPUT} ${isPassword ? "pr-11" : ""} ${
            error
              ? "border border-error focus:border-error focus:ring-error"
              : "border border-outline-variant focus:border-primary focus:ring-primary"
          } ${inputClassName}`}
          {...inputProps}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setReveal((v) => !v)}
            aria-label={reveal ? "Hide password" : "Show password"}
            aria-pressed={reveal}
            className="absolute right-2.5 rounded-sm p-1 text-on-surface-variant hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Icon name={reveal ? "visibility_off" : "visibility"} size={20} />
          </button>
        )}
      </div>
      {hint && !error && (
        <p
          id={hintId}
          className="font-body text-body-sm text-on-surface-variant"
        >
          {hint}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          className="inline-flex items-start gap-1.5 font-body text-body-sm text-error"
        >
          <Icon name="error" size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
