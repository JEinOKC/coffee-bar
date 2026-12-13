import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The app is served from S3 through CloudFront, and the API is on the same
// hostname under /api. For local work, `npm run dev` runs the API on a memory
// store (dev/server.ts) and Vite forwards /api to it.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
      '/__dev': 'http://localhost:8787',
    },
  },
  build: { outDir: 'dist', sourcemap: false },
});
