/**
 * One setup of browser tests for local runs and for GitHub Actions.
 *
 *   xx e2e                                             all tests, headed (local default)
 *   HEADLESS=true ./node_modules/.bin/playwright test  the same without windows
 *   CI=true ...                                        headless, against _site/ (what is going to be published)
 *
 * The server of dev.sh is reused when it is already running, otherwise it is started for the time of the tests.
 */
import { defineConfig, devices } from "@playwright/test";

const ci = Boolean(process.env.CI);

const port = Number(process.env.PORT || 4439);

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.e2e.ts",
  testIgnore: ["node_modules/**", "__linked/**", "_site/**"],
  forbidOnly: ci,
  retries: ci ? 2 : 0,
  workers: ci ? 1 : undefined,
  fullyParallel: true,
  // a broken test should fail fast, a healthy one takes about a second
  timeout: ci ? 30000 : 9000,
  expect: { timeout: ci ? 5000 : 2500 },
  reporter: ci ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    actionTimeout: ci ? 5000 : 2000,
    baseURL: `http://localhost:${port}`,
    headless: ci || process.env.HEADLESS === "true",
    testIdAttribute: "data-testid",
    trace: "retain-on-failure",
    viewport: { width: 1400, height: 900 },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 900 } } }],
  webServer: {
    command: "node server.ts",
    url: `http://localhost:${port}/dashboard.html`,
    env: { PORT: String(port), ROOT: ci ? "_site" : "." },
    reuseExistingServer: !ci,
  },
});
