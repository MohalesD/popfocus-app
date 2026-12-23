import { defineConfig } from "vite";
import pkg from "./package.json";

// Tauri expects a fixed port in dev and plain static files in dist/.
export default defineConfig({
  clearScreen: false,
  // Only the browser preview reads this; the app asks Rust for its version.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 1420, strictPort: true },
  build: { target: "es2022", outDir: "dist", emptyOutDir: true, rollupOptions: { input: ["index.html", "popup.html"] } },
  test: { environment: "node" },
});
