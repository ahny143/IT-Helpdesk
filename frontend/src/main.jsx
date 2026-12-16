import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ConfigProvider, theme as antdTheme } from "antd";
import App from "./App";
import { AuthProvider } from "./contexts/AuthContext";
import useTheme, { ThemeProvider } from "./contexts/ThemeContext";
import "./index.css";
import "./App.css";
function ThemedApp() { const { isDark } = useTheme(); return <ConfigProvider theme={{ algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm, token: { colorPrimary: "#1677ff", borderRadius: 8 } }}><BrowserRouter><AuthProvider><App /></AuthProvider></BrowserRouter></ConfigProvider>; }
createRoot(document.getElementById("root")).render(<React.StrictMode><ThemeProvider><ThemedApp /></ThemeProvider></React.StrictMode>);
