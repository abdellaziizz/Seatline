import { lazy } from "react";
import { Route, Routes } from "react-router";
import AppShell from "./components/AppShell.jsx";
import RequireAuth from "./auth/RequireAuth.jsx";
import RequireOrganiser from "./auth/RequireOrganiser.jsx";
import EventsPage from "./features/events/EventsPage.jsx";

// Route-level code splitting: the landing page (event list) and the shell
// load at once; every other page is its own chunk, fetched on first visit.
const page = (load, name = "default") =>
  lazy(() => load().then((module) => ({ default: module[name] })));

const SignInPage = page(() => import("./features/auth/SignInPage.jsx"));
const RegisterPage = page(() => import("./features/auth/RegisterPage.jsx"));
const EventDetailsPage = page(
  () => import("./features/events/EventDetailsPage.jsx"),
);
const SeatSelectionPage = page(
  () => import("./features/seats/SeatSelectionPage.jsx"),
);
const CheckoutPage = page(() => import("./features/checkout/CheckoutPage.jsx"));
const ProcessingPage = page(
  () => import("./features/orders/ProcessingPage.jsx"),
);
const OrderPage = page(() => import("./features/orders/OrderPage.jsx"));
const MyOrdersPage = page(() => import("./features/orders/MyOrdersPage.jsx"));
const OrganiserDashboardPage = page(
  () => import("./features/organiser/OrganiserDashboardPage.jsx"),
);
const CreateEventPage = page(
  () => import("./features/organiser/EventFormPage.jsx"),
  "CreateEventPage",
);
const EditEventPage = page(
  () => import("./features/organiser/EventFormPage.jsx"),
  "EditEventPage",
);
const SystemDashboardPage = page(
  () => import("./features/system/SystemDashboardPage.jsx"),
);
const ConcurrencyDemoPage = page(
  () => import("./features/system/ConcurrencyDemoPage.jsx"),
);
const HowItWorksPage = page(
  () => import("./features/system/HowItWorksPage.jsx"),
);
import NotFoundPage from "./features/placeholder/NotFoundPage.jsx";

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<EventsPage />} />
        <Route path="events/:id" element={<EventDetailsPage />} />
        {/* Public: anyone can look; holding asks for sign in first. */}
        <Route path="events/:id/seats" element={<SeatSelectionPage />} />
        <Route path="login" element={<SignInPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route element={<RequireAuth />}>
          <Route path="checkout/:holdId" element={<CheckoutPage />} />
          <Route path="orders/:id/processing" element={<ProcessingPage />} />
          <Route path="orders/:id" element={<OrderPage />} />
          <Route path="orders" element={<MyOrdersPage />} />
        </Route>
        <Route element={<RequireOrganiser />}>
          <Route path="organiser" element={<OrganiserDashboardPage />} />
          <Route path="organiser/events/new" element={<CreateEventPage />} />
          <Route path="organiser/events/:id/edit" element={<EditEventPage />} />
        </Route>
        <Route path="system" element={<SystemDashboardPage />} />
        <Route path="system/demo" element={<ConcurrencyDemoPage />} />
        <Route path="system/how-it-works" element={<HowItWorksPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
