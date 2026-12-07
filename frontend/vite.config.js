import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Backend the dev/preview server forwards /api requests to (same machine)
const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:5000'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react()],

  // `vite build --mode demo`: the app calls the API on its own origin (/api/...),
  // and the preview server below forwards those calls to the backend. That way a
  // single public link (e.g. a Cloudflare tunnel) serves the whole app.
  define:
    mode === 'demo'
      ? { 'import.meta.env.VITE_API_URL': JSON.stringify('/') }
      : {},

  server: {
    proxy: { '/api': BACKEND },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    proxy: { '/api': BACKEND },
    // Allow the temporary public tunnel host names
    allowedHosts: ['.trycloudflare.com', 'localhost'],
  },
}))
