import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function preloadDisplayFont(): Plugin {
  let base = "/";
  return {
    name: "preload-display-font",
    enforce: "post",
    configResolved(cfg) {
      base = cfg.base.endsWith("/") ? cfg.base : `${cfg.base}/`;
    },
    transformIndexHtml(html, ctx) {
      if (!ctx.bundle) return html;
      const font = Object.keys(ctx.bundle).find((k) => k.includes("big-shoulders-display-latin-900-normal") && k.endsWith(".woff2"));
      if (!font) return html;
      const tag = `<link rel="preload" as="font" type="font/woff2" crossorigin href="${base}${font}" />`;
      return html.replace("</head>", `  ${tag}\n  </head>`);
    },
  };
}

export default defineConfig({
  plugins: [react(), preloadDisplayFont()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
  build: {
    target: "es2022",
    outDir: "dist",
  },
});
