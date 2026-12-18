import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

// The workspace packages are compiled from source and bundled into the main
// process, so the packaged app has no runtime dependencies to install.
const workspace = {
  '@holt/core': resolve(__dirname, '../core/src/index.ts'),
  '@holt/actions': resolve(__dirname, '../actions/src/index.ts'),
};

export default defineConfig({
  main: {
    resolve: { alias: workspace },
  },
  preload: {},
  renderer: {
    plugins: [react()],
  },
});
