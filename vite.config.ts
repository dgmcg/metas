import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// BASE_PATH é definido pela publicação no GitHub (ex.: /metas/). Localmente fica "/".
export default defineConfig({
  plugins: [react()],
  base: process.env.BASE_PATH || "/",
});
