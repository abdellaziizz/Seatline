import { useEffect, useId, useRef } from "react";
import Button from "./Button.jsx";

// Confirmation dialog on the native <dialog> (focus trap, Escape and the
// backdrop come from the browser). Used before deleting or cancelling.
export default function Dialog({
  open,
  title,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "primary",
  loading = false,
  onConfirm,
  onClose,
}) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal?.();
    if (!open && dialog.open) dialog.close?.();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!loading) onClose();
      }}
      className="w-[min(28rem,calc(100vw-2rem))] rounded border border-outline-variant bg-surface-card p-0 text-on-surface-card backdrop:bg-on-surface/50"
    >
      {open && (
        <div className="flex flex-col gap-5 p-6">
          <h2
            id={titleId}
            className="font-headline text-headline-md text-on-surface"
          >
            {title}
          </h2>
          <div className="font-body text-body-md text-on-surface-variant">
            {children}
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" onClick={onClose} disabled={loading}>
              {cancelLabel}
            </Button>
            <Button
              variant={tone === "danger" ? "danger" : "primary"}
              onClick={onConfirm}
              loading={loading}
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
