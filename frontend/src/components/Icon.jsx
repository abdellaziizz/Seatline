// Material Symbols (installed locally, no CDN). Decorative by default: the
// text next to it (or the button's aria-label) carries the meaning.
export default function Icon({
  name,
  size = 20,
  className = "",
  filled = false,
}) {
  return (
    <span
      aria-hidden="true"
      className={`material-symbols-outlined ${className}`}
      style={{
        fontSize: `${size}px`,
        fontVariationSettings: filled ? '"FILL" 1' : undefined,
      }}
    >
      {name}
    </span>
  );
}
