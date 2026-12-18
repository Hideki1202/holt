import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Tests run against the TypeScript sources, so no build is needed first.
    alias: {
      '@holt/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      '@holt/actions': fileURLToPath(new URL('./packages/actions/src/index.ts', import.meta.url)),
      '@holt/server': fileURLToPath(new URL('./packages/server/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts'],
  },
});
