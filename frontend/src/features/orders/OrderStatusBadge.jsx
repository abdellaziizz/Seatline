import Badge from "../../components/Badge.jsx";

const STATUS = {
  paid: { tone: "primary", icon: "check_circle", label: "Confirmed" },
  pending: { tone: "held", icon: "schedule", label: "Pending" },
  failed: { tone: "error", icon: "error", label: "Payment failed" },
  cancelled: { tone: "sold", icon: "block", label: "Cancelled" },
};

export default function OrderStatusBadge({ status }) {
  const s = STATUS[status] ?? { tone: "neutral", icon: "help", label: status };
  return (
    <Badge tone={s.tone} icon={s.icon} mono>
      {s.label}
    </Badge>
  );
}
