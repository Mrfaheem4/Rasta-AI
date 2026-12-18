import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Standalone browser preview of the 3D map module (src/renderer/src/map), without Electron.
// Run from frontend/: npm run mapdev. Talks to the FastAPI backend through /api.
const proxy = {
  "/api": {
    target: process.env.RASTA_API_URL ?? "http://127.0.0.1:8000",
    rewrite: (path: string) => path.replace(/^\/api/, ""),
  },
};

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react()],
  server: { port: 5199, proxy, fs: { allow: [".."] } },
});
