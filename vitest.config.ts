import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    // Shared fixtures (sample-repo) use a single-writer index lock (ADR-0020).
    fileParallelism: false,
    // ADR-0058: pin the plugin selection; never read the developer's ~/.stargate/plugins.json.
    env: { STARGATE_PLUGINS: 'alora' },
  },
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
});
