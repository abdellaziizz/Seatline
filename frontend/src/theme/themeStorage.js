// Same key and colors as the inline script in index.html (keep them in sync).
export const THEME_KEY = "seatline-theme";

// <meta name="theme-color"> = the header color (surface-card) of each theme.
// The only hex values in src/: meta tags cannot read CSS variables.
export const THEME_COLOR = { light: "#FFFFFF", dark: "#1E1D1B" }; // eslint-disable-line no-restricted-syntax

export const readSavedTheme = () => {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
};

export const saveTheme = (theme) => {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // storage blocked: the choice lasts for this page only
  }
};

const DARK_QUERY = "(prefers-color-scheme: dark)";
export const systemPrefersDark = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia(DARK_QUERY).matches;

// Subscribe to OS theme changes; returns an unsubscribe function.
export const onSystemThemeChange = (callback) => {
  if (typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(DARK_QUERY);
  const listener = (event) => callback(event.matches);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
};

export const applyTheme = (theme) => {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_COLOR[theme]);
};
