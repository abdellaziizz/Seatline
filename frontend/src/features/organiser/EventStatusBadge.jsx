import Badge from "../../components/Badge.jsx";

const STATUS = {
  draft: { tone: "neutral", icon: "edit_note", label: "Draft" },
  published: { tone: "primary", icon: "public", label: "Published" },
  cancelled: { tone: "sold", icon: "block", label: "Cancelled" },
};

export default function EventStatusBadge({ status }) {
  const s = STATUS[status] ?? { tone: "neutral", icon: "help", label: status };
  return (
    <Badge tone={s.tone} icon={s.icon} mono>
      {s.label}
    </Badge>
  );
}
