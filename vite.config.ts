import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    {
      name: "priyopet-design-preview",
      apply: "serve",
      transformIndexHtml: {
        order: "pre",
        handler(html, { originalUrl }) {
          if (mode !== "development" || !/^\/design-preview(?:[/?]|$)/.test(originalUrl ?? "")) return html;
          return `<!doctype html><html lang="en"><head>
            <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
            <title>PriyoPet · Design preview</title><link rel="icon" href="/logo1.png">
          </head><body><div id="root"></div><script type="module" src="/design-preview/main.tsx"></script></body></html>`;
        },
      },
    },
    react(),
    mode === 'development' &&
    componentTagger(),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
