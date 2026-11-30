import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    globals: false,
  },
  resolve: {
    alias: [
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
});
