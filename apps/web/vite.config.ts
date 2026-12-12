import { defineConfig } from "vite";

/**
 * Vite config for the app shell.
 *
 * D-706: bundler = Vite. Content and audio are static assets with hashed names;
 * production builds emit into dist/ for the Docker/nginx image in deploy/.
 */
export default defineConfig({
  root: ".",
  publicDir: "public",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2023",
    sourcemap: true,
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    strictPort: false,
    headers: {
      // WebGPU requires a secure context; localhost qualifies, LAN access does not
      // unless the user opts into https. Keep the header harmless but explicit.
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  preview: {
    port: 4173,
  },
});
