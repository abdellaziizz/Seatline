import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { fetchMe } from "../api/auth.js";
import { setSessionExpiredHandler } from "../api/client.js";
import { clearToken, getToken, setToken } from "./session.js";
import { clearAllHolds } from "../lib/holdStorage.js";
import { useToast } from "../components/Toast.jsx";

const AuthContext = createContext(null);
export const ME_KEY = ["auth", "me"];

// status: "loading" (a saved token is being checked) | "signedIn" | "signedOut"
export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [hasToken, setHasToken] = useState(() => Boolean(getToken()));

  // A saved token -> ask the API who it belongs to (survives a refresh).
  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: fetchMe,
    enabled: hasToken,
    staleTime: 5 * 60_000,
  });

  const signIn = useCallback(
    ({ token, user }) => {
      setToken(token);
      queryClient.setQueryData(ME_KEY, user);
      setHasToken(true);
    },
    [queryClient],
  );

  const signOut = useCallback(() => {
    clearToken();
    clearAllHolds(); // the next person in this tab must not see my holds
    setHasToken(false);
    queryClient.clear(); // nobody else's orders stay in memory
  }, [queryClient]);

  // Any request answered 401 UNAUTHENTICATED / TOKEN_EXPIRED / TOKEN_INVALID:
  // clear the session and go to sign in, remembering the current page.
  useEffect(
    () =>
      setSessionExpiredHandler((_error, { path }) => {
        const hadSession = Boolean(getToken());
        clearToken();
        setHasToken(false);
        queryClient.removeQueries({ queryKey: ME_KEY });
        // A stale token found while restoring the session on page load:
        // just forget it. Public pages stay; protected ones redirect anyway.
        if (path === "/api/auth/me") return;
        const from = `${window.location.pathname}${window.location.search}`;
        if (hadSession)
          toast.show("Your session ended. Please sign in again.", {
            tone: "info",
          });
        navigate("/login", { replace: true, state: { from } });
      }),
    [navigate, queryClient, toast],
  );

  let status = "signedOut";
  if (hasToken && me.data) status = "signedIn";
  else if (hasToken && me.isPending) status = "loading";

  const value = useMemo(
    () => ({
      status,
      user: status === "signedIn" ? me.data : null,
      isOrganiser: status === "signedIn" && me.data?.role === "organiser",
      signIn,
      signOut,
    }),
    [status, me.data, signIn, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}
