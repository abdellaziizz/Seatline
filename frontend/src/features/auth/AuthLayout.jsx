import { Link } from "react-router";
import Card from "../../components/Card.jsx";

// sign_in_create_account: brand line, a card with two "tabs" (here: links,
// because each mode has its own URL), then the form.
const TAB =
  "rounded-sm px-3 py-2 text-center font-label text-label-lg transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

export default function AuthLayout({ mode, returnState, children }) {
  const tab = (to, label, active) => (
    <Link
      to={to}
      state={returnState}
      replace
      aria-current={active ? "page" : undefined}
      className={`${TAB} ${
        active
          ? "border border-outline-variant bg-surface-card text-on-surface"
          : "text-on-surface-variant hover:text-on-surface"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 py-4 md:py-10">
      <div className="flex flex-col items-center gap-2 text-center">
        <h1 className="font-headline text-headline-lg text-on-surface">
          {mode === "signin"
            ? "Sign in to Seatline"
            : "Create your Seatline account"}
        </h1>
        <p className="font-body text-body-sm text-on-surface-variant">
          Guaranteed exclusive seat holds for every live event.
        </p>
      </div>
      <Card className="flex flex-col gap-6 p-6 sm:p-8">
        <nav
          aria-label="Account"
          className="grid grid-cols-2 gap-1 rounded border border-outline-variant bg-surface-muted p-1"
        >
          {tab("/login", "Sign in", mode === "signin")}
          {tab("/register", "Create account", mode === "register")}
        </nav>
        {children}
      </Card>
    </div>
  );
}
