import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "./AuthProvider.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";

// Signed out -> sign in, then come back to this exact page.
export default function RequireAuth({ children }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading")
    return <PageSkeleton label="Checking your session" />;
  if (status === "signedOut") {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }
  return children ?? <Outlet />;
}
