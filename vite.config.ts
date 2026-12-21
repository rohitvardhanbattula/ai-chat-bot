import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    proxy: {
      '/odata': {
        target: 'http://localhost:4004',
        changeOrigin: true,
        secure: false,
        timeout: 600000
      },
      // Locally there is no BTP login, so the backend answers "not configured" instead of the page failing.
      '/admin-api': {
        target: 'http://localhost:4004',
        changeOrigin: true,
        rewrite: (p: string) => p.replace(/^\/admin-api/, '/admin'),
      }
    },
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
