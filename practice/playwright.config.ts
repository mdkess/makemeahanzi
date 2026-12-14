import { defineConfig, devices } from '@playwright/test';

// Vite allows one dev server per project, so tests reuse the normal dev port (and a running server).
const PORT = 5173;

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1000, height: 900 } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1000, height: 900 } } }],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
  },
});
