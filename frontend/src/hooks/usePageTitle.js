import { useEffect } from "react";

// Every page has a title: "Sign in · Seatline".
export default function usePageTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · Seatline` : "Seatline";
  }, [title]);
}
