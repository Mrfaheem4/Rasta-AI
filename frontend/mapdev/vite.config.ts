import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Standalone preview for the map module in ../src/renderer/src/map; talks to the FastAPI backend.
const proxy = {
  "/api": {
    target: process.env.RASTA_API_URL ?? "http://127.0.0.1:8765",
    rewrite: (path: string) => path.replace(/^\/api/, ""),
  },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5199, proxy, fs: { allow: [".."] } },
});
