import { defineConfig } from "vite";
export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    watch: { ignored: (path) => path.includes(".tmpdir") },
    proxy: { "/api": process.env.SKETCHCOACH_API || "http://127.0.0.1:3001" },
  },
});
