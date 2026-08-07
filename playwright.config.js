const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./test/e2e",
  // Curator review has its own configuration and staged v2 world. Keeping it
  // out of the ordinary v3 matrix avoids launching tests that can only skip.
  testIgnore: "**/curator-preview.spec.js",
  // Each page owns a Babylon WebGL context and several multi-megabyte world
  // artifacts. Serial execution avoids GPU-context and local-I/O contention
  // being mistaken for product regressions on free/low-resource CI runners.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "html" : "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "on-first-retry",
  },
  webServer: {
    command:
      "npm run build:client:development && npx vite preview --host 127.0.0.1 --port 4173",
    port: 4173,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 7"], viewport: { width: 320, height: 700 } },
    },
  ],
});
