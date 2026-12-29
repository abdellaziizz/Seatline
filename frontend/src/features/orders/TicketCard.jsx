import { QRCodeSVG } from "qrcode.react";

// One QR code per ticket, from ticket.code. The QR stays dark on a WHITE
// tile in both themes: scanners need the contrast.
export default function TicketCard({ ticket }) {
  const label = `${ticket.section} ${ticket.row}${ticket.number}`;
  return (
    <li className="flex flex-col items-center gap-3 rounded border border-outline-variant bg-surface p-5">
      <span className="font-label text-label-lg text-on-surface">{label}</span>
      <div className="rounded border border-outline-variant bg-white p-3">
        <QRCodeSVG
          value={ticket.code}
          size={148}
          level="M"
          marginSize={0}
          title={`QR code for ticket ${label}`}
          role="img"
          aria-label={`QR code for ticket ${label}`}
        />
      </div>
      <span className="break-all text-center font-mono text-mono-sm text-on-surface-variant">
        {ticket.code}
      </span>
    </li>
  );
}
