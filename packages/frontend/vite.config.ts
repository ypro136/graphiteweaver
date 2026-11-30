import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  // The Electron shell loads the built files from disk.
  base: './',
  plugins: [react()],
  resolve: {
    alias: [
      // Node built-ins are shimmed for the Electron renderer (nodeIntegration).
      { find: /^events$/, replacement: path.resolve(__dirname, 'src/shims/events.ts') },
      { find: /^child_process$/, replacement: path.resolve(__dirname, 'src/shims/child_process.ts') },
      { find: /^fs$/, replacement: path.resolve(__dirname, 'src/shims/fs.ts') },
      // Subpath aliases must come before the bare package aliases.
      {
        find: '@graphiteweaver/frontend/services/daemonClient',
        replacement: path.resolve(__dirname, 'src/services/daemonClient.node.ts'),
      },
      {
        find: '@graphiteweaver/shared/utils',
        replacement: path.resolve(__dirname, '../shared/src/utils/index-browser.ts'),
      },
      {
        find: '@graphiteweaver/graph-executor/validation',
        replacement: path.resolve(__dirname, '../graph-executor/src/validation/index.ts'),
      },
      {
        find: '@graphiteweaver/graph-executor/engine',
        replacement: path.resolve(__dirname, '../graph-executor/src/engine/index.ts'),
      },
      {
        find: '@graphiteweaver/graph-executor/simulation',
        replacement: path.resolve(__dirname, '../graph-executor/src/simulation/index.ts'),
      },
      {
        find: '@graphiteweaver/shared',
        replacement: path.resolve(__dirname, '../shared/src/index-browser.ts'),
      },
      {
        find: '@graphiteweaver/graph-executor',
        replacement: path.resolve(__dirname, '../graph-executor/src/index.ts'),
      },
    ],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
  build: {
    rollupOptions: {
      // Only the native SQLite module must stay external; Node built-ins are
      // replaced by the renderer shims above.
      external: ['better-sqlite3'],
    },
  },
});