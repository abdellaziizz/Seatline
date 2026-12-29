// card-elevated from the design: white card, 1px hairline, no heavy shadow.
export default function Card({
  as: Tag = "section",
  className = "",
  children,
  ...rest
}) {
  return (
    <Tag
      className={`rounded border border-outline-variant bg-surface-card text-on-surface-card ${className}`}
      {...rest}
    >
      {children}
    </Tag>
  );
}
