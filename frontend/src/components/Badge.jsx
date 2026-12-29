import Icon from "./Icon.jsx";

// Status pills. Always text (and usually an icon): never color alone.
const TONES = {
  neutral: "bg-surface-muted text-on-surface-variant border-outline-variant",
  primary: "bg-primary-container text-on-primary-container border-primary",
  held: "bg-seat-held-container text-on-seat-held-container border-seat-held",
  sold: "bg-seat-sold-container text-on-seat-sold-container border-outline-variant",
  error: "bg-error-container text-on-error-container border-error",
};

export default function Badge({
  tone = "neutral",
  icon,
  mono = false,
  className = "",
  children,
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 ${
        mono ? "font-mono text-mono-sm" : "font-label text-label-sm"
      } ${TONES[tone]} ${className}`}
    >
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}
