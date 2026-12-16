import { createContext, useContext, useEffect, useMemo, useState } from "react";

const ThemeContext = createContext(null);
const STORAGE_KEY = "it-helpdesk-theme";

export function ThemeProvider({ children }) {
    const [mode, setMode] = useState(() => window.localStorage.getItem(STORAGE_KEY) || "dark");
    const isDark = mode === "dark";
    useEffect(() => { document.documentElement.dataset.theme = mode; window.localStorage.setItem(STORAGE_KEY, mode); }, [mode]);
    const value = useMemo(() => ({ mode, isDark, toggle: () => setMode((current) => current === "dark" ? "light" : "dark") }), [mode, isDark]);
    return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export default function useTheme() { return useContext(ThemeContext); }
