import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { APP_VERSION } from '../shared/version.js';

const builtAt = new Date().toISOString();

export default defineConfig({
  plugins: [react(), {
    // dist/version.json: the server reads it at start-up and warns if the screen is older than the server
    name: 'app-version',
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: APP_VERSION, builtAt }, null, 2) }); },
  }],
  define: { __BUILT_AT__: JSON.stringify(builtAt) },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:4000' },
    fs: { allow: ['..'] }, // shared/ (section logic used by both server and browser)
  },
});
