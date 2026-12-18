import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {
    build: { lib: { entry: resolve(__dirname, "src/main/Main.ts") } },
  },
  preload: {
    build: { lib: { entry: resolve(__dirname, "src/preload/Preload.ts") } },
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    build: { rollupOptions: { input: resolve(__dirname, "src/renderer/index.html") } },
    plugins: [react()],
  },
});
