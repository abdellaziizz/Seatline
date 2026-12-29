import { Route, Routes } from "react-router";
import AppShell from "./components/AppShell.jsx";
import RequireAuth from "./auth/RequireAuth.jsx";
import RequireOrganiser from "./auth/RequireOrganiser.jsx";
import SignInPage from "./features/auth/SignInPage.jsx";
import RegisterPage from "./features/auth/RegisterPage.jsx";
import ComingSoon from "./features/placeholder/ComingSoon.jsx";
import NotFoundPage from "./features/placeholder/NotFoundPage.jsx";

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<ComingSoon title="Live events" phase={3} />} />
        <Route path="login" element={<SignInPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route element={<RequireAuth />}>
          <Route
            path="orders"
            element={<ComingSoon title="My orders" phase={4} />}
          />
        </Route>
        <Route element={<RequireOrganiser />}>
          <Route
            path="organiser"
            element={<ComingSoon title="Organizer dashboard" phase={4} />}
          />
        </Route>
        <Route
          path="system"
          element={<ComingSoon title="System" phase={5} />}
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
