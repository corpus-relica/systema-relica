import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "fs";
import { resolve } from "path";

const rootPkg = JSON.parse(
  readFileSync(resolve(__dirname, "../../package.json"), "utf-8"),
);

export const BUNDLED_SETTINGS = ["VITE_PORTAL_API_URL", "VITE_RELICA_API_URL"];

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  envDir: "../../",
  envPrefix: BUNDLED_SETTINGS,
  define: {
    "process.env.NODE_ENV": JSON.stringify(
      mode === "production" ? "production" : "development",
    ),
    __APP_VERSION__: JSON.stringify(rootPkg.version),
    __RELEASE_SHA__: JSON.stringify(process.env.RELEASE_SHA ?? ""),
  },
  server: {
    host: true,
  },
  base: "./",
  build: {
    sourcemap: false,
  },
  esbuild: {
    target: "es2020",
    keepNames: false,
    minifyIdentifiers: false,
    minifySyntax: false,
    minifyWhitespace: false,
  },
  optimizeDeps: {
    include: ["@mui/icons-material"],
    esbuildOptions: {
      target: "es2020",
    },
  },
}));
