import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The React app lives in client/. In development Vite proxies /api to the
// Express server on port 3001, so the browser only ever talks to one origin.
export default defineConfig({
  root: "client",
  plugins: [react()],
  build: { outDir: "../dist/client", emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:3001" },
  },
});
