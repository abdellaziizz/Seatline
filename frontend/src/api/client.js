// The ONLY place that calls fetch.
// - relative URLs only (same origin: Vite proxy in dev, reverse proxy in prod)
// - adds the Bearer token, unwraps { status, data }, accepts an empty 204
// - every failure becomes an ApiError; the backend's `stack` (sent in
//   development) is never read, so it can never reach the screen
import { getToken } from "../auth/session.js";

export class ApiError extends Error {
  constructor({ status, code, message, details, retryAfterSeconds }) {
    super(message);
    this.name = "ApiError";
    this.status = status; // 0 = network error (no response)
    this.code = code; // e.g. SEATS_UNAVAILABLE, RATE_LIMITED; may be undefined
    this.details = details; // e.g. { unavailableSeatIds: [7] }
    this.retryAfterSeconds = retryAfterSeconds; // number | undefined
  }
}

// 401 codes that mean "your session is gone" (not "wrong password").
export const SESSION_CODES = new Set([
  "UNAUTHENTICATED",
  "TOKEN_EXPIRED",
  "TOKEN_INVALID",
]);

let onSessionExpired = null;
// AuthProvider registers this (clear session + go to sign in). Returns an
// unsubscribe function.
export const setSessionExpiredHandler = (handler) => {
  onSessionExpired = handler;
  return () => {
    if (onSessionExpired === handler) onSessionExpired = null;
  };
};

const FALLBACK_MESSAGES = {
  0: "Can't reach Seatline. Check your connection and try again.",
  429: "Too many requests. Please wait a moment.",
  500: "Something went wrong on our side. Please try again.",
  502: "Seatline is not reachable right now. Please try again.",
  503: "Seatline is busy right now. Please try again.",
  504: "Seatline is not reachable right now. Please try again.",
};

const parseRetryAfter = (details, headers) => {
  const fromDetails = Number(details?.retryAfterSeconds);
  if (Number.isFinite(fromDetails) && fromDetails > 0) return fromDetails;
  const fromHeader = Number(headers?.get?.("Retry-After"));
  if (Number.isFinite(fromHeader) && fromHeader > 0) return fromHeader;
  return undefined;
};

// Build an ApiError from a non-2xx response. Exported for tests.
export const toApiError = (status, json, headers) => {
  const body = json && typeof json === "object" ? json : {};
  const code = typeof body.code === "string" ? body.code : undefined;
  // A 500 is always unexpected (handled errors are 4xx or 503). In
  // development its message (and code) can be a raw database error, so its
  // text is never shown.
  const unexpected = status === 500;
  const message =
    !unexpected && typeof body.message === "string" && body.message
      ? body.message
      : (FALLBACK_MESSAGES[status] ??
        "Something went wrong. Please try again.");
  return new ApiError({
    status,
    code,
    message,
    details: body.details,
    retryAfterSeconds: parseRetryAfter(body.details, headers),
  });
};

// Returns { data, body, status, headers }. Most callers only need `data`.
// `allowStatus`: non-2xx statuses that are an ANSWER, not an error (/health
// sends 503 with the same body, saying which service is down).
export async function request(
  path,
  { method = "GET", body, headers = {}, signal, allowStatus = [] } = {},
) {
  const finalHeaders = { Accept: "application/json", ...headers };
  const token = getToken();
  if (token) finalHeaders.Authorization = `Bearer ${token}`;
  if (body !== undefined) finalHeaders["Content-Type"] = "application/json";

  // Resolve against the current page, so the browser stays on ONE origin.
  const url = new URL(path, window.location.href);

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: finalHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message: FALLBACK_MESSAGES[0],
    });
  }

  if (response.status === 204) {
    return {
      data: undefined,
      body: undefined,
      status: 204,
      headers: response.headers,
    };
  }

  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null; // e.g. an HTML error page from a proxy
  }

  if (!response.ok && !allowStatus.includes(response.status)) {
    const error = toApiError(response.status, json, response.headers);
    if (response.status === 401 && SESSION_CODES.has(error.code)) {
      onSessionExpired?.(error, { path });
    }
    throw error;
  }

  return {
    data: json?.data,
    body: json,
    status: response.status,
    headers: response.headers,
  };
}

export const get = async (path, options) => (await request(path, options)).data;
