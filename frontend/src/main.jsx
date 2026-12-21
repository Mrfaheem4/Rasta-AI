import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/pixelify-sans/600.css";
import "./theme/tokens.css";
import "./theme/base.css";
import { App } from "./App.jsx";

document.documentElement.dataset.theme = localStorage.getItem("rasta-theme") ?? "glade";
createRoot(document.getElementById("root")).render(<App />);
