import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import VitePluginChecker from "vite-plugin-checker";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), VitePluginChecker({ typescript: true })],
  build: {
    lib: {
      entry: "src/index.ts",
      name: "GraphView", // Global name for the component
      formats: ["es", "cjs"], // Output formats
    },
    rollupOptions: {
      // Peer/host-provided libraries stay external — bundling three/mobx
      // duplicated them into every consumer (1.8 MB chunk pre-#909) and
      // risked split singletons (two MobX instances, two three instances).
      external: [
        "@relica/websocket-contracts",
        "react",
        "react-dom",
        "three",
        "mobx",
        "mobx-react",
      ],
    },
  },
});
