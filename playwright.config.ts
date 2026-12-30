/**
 * Playwright configuration - one setup for local runs and for GitHub Actions.
 * The only difference between the two is driven by CI env var (set automatically by GitHub Actions):
 *
 *   locally : ALWAYS headed, reuses the server already started with dev.sh (or starts its own), no retries
 *   in CI   : headless, serves assembled _site/ (exactly what will be published), 2 retries, test.only forbidden
 *
 * No headed/headless flags belong to commands nor test files - mode comes only from here.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e            (or: ./node_modules/.bin/playwright test)
 *
 * Run one file:
 *   ./node_modules/.bin/playwright test dashboard.e2e.ts
 *
 * Headless also locally (no browser windows):
 *   HEADLESS=true ./node_modules/.bin/playwright test
 *
 * Other port (has to match the running dev.sh):
 *   PORT=8080 ./node_modules/.bin/playwright test
 */
import { defineConfig, devices } from "@playwright/test";

const ci = Boolean(process.env.CI);

const port = process.env.PORT || "4435";

const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: ".",
  testMatch: "*.e2e.ts",
  testIgnore: ["node_modules/**", "__linked/**", "_site/**"],
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 2 : 0,
  workers: ci ? 1 : undefined,
  reporter: ci ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    // locally headed by default. HEADLESS=true forces headless also locally
    // (used by AI agent during implementation, so no browser windows blink on the screen)
    headless: ci || process.env.HEADLESS === "true",
    testIdAttribute: "data-testid",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: ci ? `ROOT=_site PORT=${port} node server.ts` : `PORT=${port} node server.ts`,
    url: `${baseURL}/dashboard.html`,
    reuseExistingServer: !ci,
    env: { NODE_OPTIONS: "" },
  },
});
