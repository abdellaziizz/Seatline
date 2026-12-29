import Icon from "./Icon.jsx";

// Form-level or page-level message. role="alert" so screen readers hear it
// as soon as it appears.
const TONES = {
  error: {
    box: "bg-error-container text-on-error-container border-error",
    icon: "error",
  },
  info: {
    box: "bg-primary-container text-on-primary-container border-primary",
    icon: "info",
  },
  warning: {
    box: "bg-seat-held-container text-on-seat-held-container border-seat-held",
    icon: "warning",
  },
};

export default function Alert({
  tone = "error",
  title,
  children,
  className = "",
}) {
  const { box, icon } = TONES[tone];
  return (
    <div
      role="alert"
      className={`flex items-start gap-2.5 rounded border px-3.5 py-3 ${box} ${className}`}
    >
      <Icon name={icon} size={18} className="mt-0.5 shrink-0" />
      <div className="flex flex-col gap-0.5 font-body text-body-sm">
        {title && <p className="font-label text-label-lg">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}
