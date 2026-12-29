import { Route, Routes } from "react-router";
import AppShell from "./components/AppShell.jsx";
import RequireAuth from "./auth/RequireAuth.jsx";
import RequireOrganiser from "./auth/RequireOrganiser.jsx";
import SignInPage from "./features/auth/SignInPage.jsx";
import RegisterPage from "./features/auth/RegisterPage.jsx";
import EventsPage from "./features/events/EventsPage.jsx";
import EventDetailsPage from "./features/events/EventDetailsPage.jsx";
import SeatSelectionPage from "./features/seats/SeatSelectionPage.jsx";
import CheckoutPage from "./features/checkout/CheckoutPage.jsx";
import ProcessingPage from "./features/orders/ProcessingPage.jsx";
import OrderPage from "./features/orders/OrderPage.jsx";
import MyOrdersPage from "./features/orders/MyOrdersPage.jsx";
import OrganiserDashboardPage from "./features/organiser/OrganiserDashboardPage.jsx";
import {
  CreateEventPage,
  EditEventPage,
} from "./features/organiser/EventFormPage.jsx";
import SystemDashboardPage from "./features/system/SystemDashboardPage.jsx";
import ConcurrencyDemoPage from "./features/system/ConcurrencyDemoPage.jsx";
import HowItWorksPage from "./features/system/HowItWorksPage.jsx";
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
