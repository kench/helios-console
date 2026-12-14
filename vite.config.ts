import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  // Vite resolves tsconfig.json's `paths` (the `~/*` alias) itself.
  resolve: { tsconfigPaths: true },
});
