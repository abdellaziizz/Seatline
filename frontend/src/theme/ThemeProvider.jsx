import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import {
  applyTheme,
  onSystemThemeChange,
  readSavedTheme,
  saveTheme,
  systemPrefersDark,
} from "./themeStorage.js";

const ThemeContext = createContext(null);

// First visit: follow the OS, and keep following it while it changes.
// After the first click on the toggle: the saved choice wins from then on.
export function ThemeProvider({ children }) {
  const [saved, setSaved] = useState(readSavedTheme); // "light" | "dark" | null
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => onSystemThemeChange(setSystemDark), []);

  const theme = saved ?? (systemDark ? "dark" : "light");

  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    const next = theme === "dark" ? "light" : "dark";
    // fade colors for one switch only (tokens.css .theme-transition)
    const root = document.documentElement;
    root.classList.add("theme-transition");
    window.setTimeout(() => root.classList.remove("theme-transition"), 200);
    saveTheme(next);
    setSaved(next);
  }, [theme]);

  const value = useMemo(
    () => ({ theme, isSystem: saved === null, toggleTheme }),
    [theme, saved, toggleTheme],
  );
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside <ThemeProvider>");
  return context;
}
