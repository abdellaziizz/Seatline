import { Suspense, useEffect, useId, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import Logo from "./Logo.jsx";
import Icon from "./Icon.jsx";
import { ButtonLink } from "./Button.jsx";
import ThemeToggle from "../theme/ThemeToggle.jsx";
import { PageSkeleton } from "./Skeleton.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";

const NAV_LINK =
  "rounded px-3.5 py-2 font-label text-label-lg transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const navClass = (isActive) =>
  `${NAV_LINK} ${
    isActive
      ? "bg-primary-container text-on-primary-container"
      : "text-on-surface-variant hover:bg-surface-muted hover:text-on-surface"
  }`;

const initials = (name = "") =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";

function useNavItems() {
  const { isOrganiser } = useAuth();
  return [
    // The buying flow (event, seats, checkout) belongs to "Events".
    { to: "/", label: "Events", match: /^\/($|events(\/|$)|checkout(\/|$))/ },
    { to: "/orders", label: "My Orders", match: /^\/orders(\/|$)/ },
    ...(isOrganiser
      ? [{ to: "/organiser", label: "Organizer", match: /^\/organiser(\/|$)/ }]
      : []),
    { to: "/system", label: "System", match: /^\/system(\/|$)/ },
  ];
}

// A nav link that is "current" for its whole section of the site.
function SectionLink({ item, onClick }) {
  const { pathname } = useLocation();
  const active = item.match.test(pathname);
  return (
    <Link
      to={item.to}
      aria-current={active ? "page" : undefined}
      className={navClass(active)}
      onClick={onClick}
    >
      {item.label}
    </Link>
  );
}

// Close a popup on Escape or a click outside it.
function useDismiss(open, setOpen, ref) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === "Escape" && setOpen(false);
    const onClick = (event) =>
      ref.current && !ref.current.contains(event.target) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open, setOpen, ref]);
}

function UserMenu() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const menuId = useId();
  useDismiss(open, setOpen, ref);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Account menu for ${user.display_name}`}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2.5 rounded-full border border-outline-variant bg-surface-card py-1.5 pl-1.5 pr-3 transition-colors duration-state-change ease-state-change hover:border-outline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary font-label text-label-sm text-on-primary">
          {initials(user.display_name)}
        </span>
        <span className="hidden max-w-40 truncate font-label text-label-lg text-on-surface sm:inline">
          {user.display_name}
        </span>
        <Icon
          name="expand_more"
          size={18}
          className="text-on-surface-variant"
        />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          className="absolute right-0 top-full z-40 mt-2 w-64 rounded border border-outline-variant bg-surface-card p-2 text-on-surface-card shadow-sm"
        >
          <div className="border-b border-outline-variant px-3 pb-3 pt-1">
            <p className="truncate font-label text-label-lg text-on-surface">
              {user.display_name}
            </p>
            <p className="truncate font-body text-body-sm text-on-surface-variant">
              {user.email}
            </p>
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              signOut();
              navigate("/", { replace: true });
            }}
            className="mt-1 flex w-full items-center gap-2 rounded px-3 py-2 text-left font-label text-label-lg text-on-surface hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Icon name="logout" size={18} />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function MobileMenu({ items }) {
  const { status, user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const panelId = useId();
  useDismiss(open, setOpen, ref);
  const close = () => setOpen(false);

  return (
    <div ref={ref} className="md:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-outline-variant bg-surface-card text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Icon name={open ? "close" : "menu"} size={20} />
      </button>
      {open && (
        <div
          id={panelId}
          className="absolute inset-x-0 top-16 z-40 border-b border-outline-variant bg-surface-card px-4 pb-4 pt-2 shadow-sm"
        >
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {items.map((item) => (
              <SectionLink key={item.to} item={item} onClick={close} />
            ))}
          </nav>
          <div className="mt-3 border-t border-outline-variant pt-3">
            {status === "signedIn" ? (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-label text-label-lg text-on-surface">
                    {user.display_name}
                  </p>
                  <p className="truncate font-body text-body-sm text-on-surface-variant">
                    {user.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    signOut();
                    navigate("/", { replace: true });
                  }}
                  className={`${NAV_LINK} inline-flex items-center gap-2 border border-outline-variant text-on-surface`}
                >
                  <Icon name="logout" size={18} />
                  Sign out
                </button>
              </div>
            ) : (
              <ButtonLink
                to="/login"
                state={{ from: location.pathname }}
                block
                onClick={close}
              >
                Sign in
              </ButtonLink>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// A new page (not a new ?page=2 of the same one): start at the top, and move
// keyboard / screen-reader focus to the page content, unless the page itself
// already focused something inside it (e.g. a form error).
function useRouteFocus(mainRef) {
  const { pathname } = useLocation();
  // The previous path, not a "first render" flag: StrictMode runs effects
  // twice on mount, and that must not count as a navigation.
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    window.scrollTo?.(0, 0);
    const main = mainRef.current;
    const active = document.activeElement;
    if (main && (!active || active === document.body || !main.contains(active)))
      main.focus({ preventScroll: true });
  }, [pathname, mainRef]);
}

export default function AppShell() {
  const { status } = useAuth();
  const location = useLocation();
  const items = useNavItems();
  const mainRef = useRef(null);
  useRouteFocus(mainRef);
  const onAuthPage = ["/login", "/register"].includes(location.pathname);

  return (
    <div className="flex min-h-screen flex-col bg-surface text-on-surface">
      <a
        href="#main"
        className="sr-only z-50 rounded bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-outline-variant bg-surface-card">
        <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 md:px-page-margin">
          <div className="flex min-w-0 items-center gap-8">
            <Logo className="h-8" />
            <nav
              aria-label="Primary navigation"
              className="hidden items-center gap-1 md:flex"
            >
              {items.map((item) => (
                <SectionLink key={item.to} item={item} />
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <div className="hidden md:block">
              {status === "signedIn" && <UserMenu />}
              {status === "signedOut" && !onAuthPage && (
                <ButtonLink
                  to="/login"
                  state={{ from: `${location.pathname}${location.search}` }}
                  size="sm"
                >
                  Sign in
                </ButtonLink>
              )}
            </div>
            <MobileMenu items={items} />
          </div>
        </div>
      </header>
      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 focus:outline-none md:px-page-margin md:py-10"
      >
        {/* Each page is a lazy chunk: the header stays while it loads. */}
        <Suspense fallback={<PageSkeleton label="Loading page" />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
