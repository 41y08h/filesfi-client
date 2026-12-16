import React, {
  createContext,
  FC,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";
import { useLocalStorageString } from "../hooks/useLocalStorage";

export type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const STORAGE_KEY = "filesfi-theme";
const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("Expected ThemeContext to be initialized");
  return ctx;
}

function subscribeSystemTheme(callback: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getSystemTheme(): Theme {
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export const ThemeProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [storedTheme, setStoredTheme] = useLocalStorageString(STORAGE_KEY, "");
  const systemTheme = useSyncExternalStore<Theme>(
    subscribeSystemTheme,
    getSystemTheme,
    () => "light"
  );

  const theme: Theme =
    storedTheme === "dark" || storedTheme === "light"
      ? storedTheme
      : systemTheme;

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const setTheme = useCallback(
    (next: Theme) => {
      setStoredTheme(next);
    },
    [setStoredTheme]
  );

  const toggleTheme = useCallback(() => {
    setStoredTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setStoredTheme]);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};
