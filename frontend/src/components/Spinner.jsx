export default function Spinner({ size = 16, className = "" }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
