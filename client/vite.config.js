import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Pre-bundle heavy deps at startup so Vite does not re-optimize mid-session,
  // which would invalidate in-flight lazy chunks and blank the page until refresh.
  optimizeDeps: {
    include: ["framer-motion", "react", "react-dom", "react-router-dom", "axios"],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react": ["react", "react-dom", "react-router-dom"],
          "vendor-motion": ["framer-motion"],
          "vendor-ui": ["react-toastify", "axios"],
        },
      },
    },
    target: "es2020",
    minify: "esbuild",
    cssMinify: true,
  },
});
