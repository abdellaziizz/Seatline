import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./client.js";

// Retry a QUERY only when it may help (network or 5xx), never on 4xx.
// MUTATIONS never retry automatically: a hold or a checkout must be sent
// once, and the rate limit is shared by hold and release (section 5).
const shouldRetry = (failureCount, error) => {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return false;
  }
  return failureCount < 2;
};

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, staleTime: 10_000 },
      mutations: { retry: false },
    },
  });
