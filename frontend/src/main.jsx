import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./theme/tokens.css";
import "./theme/base.css";
import { App } from "./App.jsx";

const saved = localStorage.getItem("rasta-theme");
document.documentElement.dataset.theme = saved === "light" ? "light" : "dark";
createRoot(document.getElementById("root")).render(<App />);
