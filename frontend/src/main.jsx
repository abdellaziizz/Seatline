import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import Providers from "./Providers.jsx";
import App from "./App.jsx";
import { purgeStaleHolds } from "./lib/holdStorage.js";
import "./index.css";

// Old copies of holds (over an hour) are useless: drop them on start.
purgeStaleHolds();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <Providers>
        <App />
      </Providers>
    </BrowserRouter>
  </StrictMode>,
);
