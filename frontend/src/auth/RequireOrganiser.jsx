import { Outlet } from "react-router";
import { useAuth } from "./AuthProvider.jsx";
import RequireAuth from "./RequireAuth.jsx";
import ErrorState from "../components/ErrorState.jsx";
import { ButtonLink } from "../components/Button.jsx";

// The API role is "organiser"; the screens say "Organizer" (as the design).
function OrganiserOnly({ children }) {
  const { isOrganiser } = useAuth();
  if (!isOrganiser) {
    return (
      <div className="mx-auto max-w-xl">
        <ErrorState
          icon="lock"
          tone="neutral"
          code="FORBIDDEN"
          title="Organizer accounts only"
          headingLevel={1}
          actions={<ButtonLink to="/">Browse events</ButtonLink>}
        >
          This page is for event organizers. Your account is a customer account.
        </ErrorState>
      </div>
    );
  }
  return children ?? <Outlet />;
}

export default function RequireOrganiser({ children }) {
  return (
    <RequireAuth>
      <OrganiserOnly>{children}</OrganiserOnly>
    </RequireAuth>
  );
}
