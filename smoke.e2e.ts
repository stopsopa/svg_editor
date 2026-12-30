/**
 * E2E of smoke.html - the "setup smoke test" case study: proves the toolchain in a real browser
 * (ts importing ts after transpilation, npm packages through importmap, LZString classic script,
 * config loaded with fetch, CSP blocking inline scripts).
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test smoke.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test smoke.e2e.ts -g "csp"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test smoke.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

// the csp check injects an inline script on purpose, browser reports the refusal as console error
const allowed = [/Content Security Policy/i];

test.describe("smoke.e2e.ts", () => {
  test("page loads, header links back to dashboard", async ({ page }) => {
    await openPage(page, "/smoke.html", allowed);

    await expect(page.getByTestId("header-title")).toHaveText("Setup smoke test");

    await page.getByTestId("header-dashboard").click();

    await expect(page).toHaveURL(/dashboard\.html/);
  });

  test("every check of the toolchain passes", async ({ page }) => {
    await openPage(page, "/smoke.html", allowed);

    await expect(page.getByTestId("smoke-ts-import")).toHaveText("5");

    await expect(page.getByTestId("smoke-config")).toHaveText("3");

    await expect(page.getByTestId("smoke-dompurify")).toHaveText("script removed, path kept");

    await expect(page.getByTestId("smoke-idiomorph")).toHaveText("2 two same element");

    await expect(page.getByTestId("smoke-lzstring")).toHaveText(/^ok \(\d+ chars\)$/);

    await expect(page.locator('[data-testid^="smoke-row-"][data-ok="false"]')).toHaveCount(0);
  });

  test("csp blocks inline script", async ({ page }) => {
    await openPage(page, "/smoke.html", allowed);

    await expect(page.getByTestId("smoke-csp")).toHaveText("blocked");
  });
});
