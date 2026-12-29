// Where to go after signing in. Only same-site paths ("/orders"), never
// "//evil.com" or "https://...": an open redirect would let a link send a
// freshly signed-in user to another site.
export const safeReturnPath = (value, fallback = "/") => {
  if (typeof value !== "string") return fallback;
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.startsWith("/\\")
  ) {
    return fallback;
  }
  if (value.startsWith("/login") || value.startsWith("/register"))
    return fallback;
  return value;
};
