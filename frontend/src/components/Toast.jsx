import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import Icon from "./Icon.jsx";

const ToastContext = createContext(null);

const TONES = {
  info: {
    box: "border-outline-variant bg-surface-card text-on-surface-card",
    icon: "info",
  },
  success: {
    box: "border-primary bg-primary-container text-on-primary-container",
    icon: "check_circle",
  },
  error: {
    box: "border-error bg-error-container text-on-error-container",
    icon: "error",
  },
};

// Toasts live in two aria-live regions that are ALWAYS in the DOM (a region
// added together with its text is often not announced). Errors use
// "assertive", everything else "polite".
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);

  const dismiss = useCallback(
    (id) => setToasts((list) => list.filter((t) => t.id !== id)),
    [],
  );

  const show = useCallback(
    (message, { tone = "info", duration = 6000 } = {}) => {
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-3), { id, message, tone }]);
      if (duration) window.setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss],
  );

  const value = useMemo(() => ({ show, dismiss }), [show, dismiss]);
  const region = (assertive) => (
    <div
      aria-live={assertive ? "assertive" : "polite"}
      aria-atomic="false"
      className="flex flex-col gap-2"
    >
      {toasts
        .filter((t) => (t.tone === "error") === assertive)
        .map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded border px-4 py-3 font-body text-body-sm shadow-sm ${TONES[t.tone].box}`}
          >
            <Icon
              name={TONES[t.tone].icon}
              size={18}
              className="mt-0.5 shrink-0"
            />
            <p className="flex-1">{t.message}</p>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="-mr-1 rounded-sm p-0.5 opacity-80 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
    </div>
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col gap-2 sm:left-auto sm:right-6 sm:w-96">
        {region(false)}
        {region(true)}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside <ToastProvider>");
  return context;
}
