import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { logPlugin } from './server/log.ts';

export default defineConfig({
  server: { host: true },
  plugins: [logPlugin(fileURLToPath(new URL('./logs', import.meta.url)))],
  test: {
    include: ['test/**/*.test.ts'],
    globals: true,
  },
});
