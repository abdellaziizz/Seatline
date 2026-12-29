import { useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "./api/queryClient.js";
import { ThemeProvider } from "./theme/ThemeProvider.jsx";
import { ToastProvider } from "./components/Toast.jsx";
import { AuthProvider } from "./auth/AuthProvider.jsx";

// Everything except the router (tests wrap these in a MemoryRouter).
export default function Providers({ children, queryClient }) {
  const [client] = useState(() => queryClient ?? createQueryClient());
  return (
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <ToastProvider>
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
