import { useLocation } from "react-router";
import { safeReturnPath } from "../../lib/redirect.js";

// The page we came from (RequireAuth / a 401 / the "Sign in" button put it
// in location.state.from). Kept when switching between the two tabs.
export default function useAuthRedirect() {
  const location = useLocation();
  const from = location.state?.from;
  return {
    returnTo: safeReturnPath(from),
    returnState: from ? { from } : undefined,
  };
}
