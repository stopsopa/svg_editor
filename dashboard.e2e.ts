/**
 * E2E of dashboard.html - entry point to all case studies, rendered from casestudies.ts.
 * Covers: every card rendered, every "open" link leads to a working page with a way back,
 * every error chip lands on an existing element, filters (also restored from the url), link to the editor.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test dashboard.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test dashboard.e2e.ts -g "filters"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test dashboard.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";

import { caseStudies, withPage } from "./casestudies.ts";
import { openPage } from "./e2e.helpers.ts";

const pages = caseStudies.filter((item) => item.kind === "case study");

// pages which report expected console errors (see their own e2e files)
const allowed: Record<string, RegExp[]> = { smoke: [/Content Security Policy/i] };

test.describe("dashboard.e2e.ts", () => {
  test("renders a card for every case study and a row for every lib-only module", async ({ page }) => {
    await openPage(page, "/dashboard.html");

    for (const item of pages) {
      await expect(page.getByTestId(`dashboard-card-${item.slug}`)).toBeVisible();

      await expect(page.getByTestId(`dashboard-status-${item.slug}`)).toHaveText(item.status);
    }

    for (const item of caseStudies.filter((entry) => entry.kind === "lib-only")) {
      await expect(page.getByTestId(`dashboard-libonly-${item.slug}`)).toBeVisible();
    }

    const done = caseStudies.filter((item) => item.status === "done").length;

    await expect(page.getByTestId("dashboard-progress")).toHaveText(`progress: ${done} / ${caseStudies.length} done`);
  });

  test("cards of not started case studies have no open link", async ({ page }) => {
    await openPage(page, "/dashboard.html");

    for (const item of pages.filter((entry) => entry.status === "todo")) {
      await expect(page.getByTestId(`dashboard-open-${item.slug}`)).toHaveCount(0);
    }
  });

  for (const item of withPage()) {
    test(`open link of ${item.slug} leads to a working page with a way back`, async ({ page }) => {
      await openPage(page, "/dashboard.html");

      await page.getByTestId(`dashboard-open-${item.slug}`).click();

      await expect(page).toHaveURL(new RegExp(`${item.slug}\\.html`));

      await openPage(page, `/${item.slug}.html`, allowed[item.slug] || []);

      await expect(page.getByTestId("header-title")).toHaveText(item.title);

      await page.getByTestId("header-dashboard").click();

      await expect(page).toHaveURL(/dashboard\.html/);

      for (const error of item.errors) {
        await page.goto(`/${item.slug}.html#${error.id}`);

        await expect(page.locator(`[id="${error.id}"]`), `${item.slug}: element with id ${error.id}`).toHaveCount(1);
      }
    });
  }

  test("filters reduce the set and are kept in the url", async ({ page }) => {
    await openPage(page, "/dashboard.html");

    await page.getByTestId("dashboard-filter-text").fill("bezier");

    await expect(page.getByTestId("dashboard-card-bezier")).toBeVisible();

    await expect(page.getByTestId("dashboard-card-coords")).toHaveCount(0);

    await expect(page).toHaveURL(/[?&]t=bezier/);

    await page.getByTestId("dashboard-filter-text").fill("");

    await page.getByTestId("dashboard-filter-group").selectOption("path operations");

    const expected = pages.filter((item) => item.group === "path operations").length;

    await expect(page.getByTestId("dashboard-groups")).toHaveAttribute("data-count", String(expected));

    await expect(page).toHaveURL(/[?&]g=path/);

    await page.getByTestId("dashboard-filter-text").fill("zzzz-nothing");

    await expect(page.getByTestId("dashboard-empty")).toBeVisible();
  });

  test("filtered view can be opened from a link", async ({ page }) => {
    await openPage(page, "/dashboard.html?s=done");

    const done = pages.filter((item) => item.status === "done").length;

    await expect(page.getByTestId("dashboard-groups")).toHaveAttribute("data-count", String(done));

    await expect(page.getByTestId("dashboard-filter-status")).toHaveValue("done");
  });

  test("link to the main editor works", async ({ page }) => {
    await openPage(page, "/dashboard.html");

    await page.getByTestId("dashboard-open-editor").click();

    await expect(page).toHaveURL(/index\.html/);

    await expect(page.locator("body")).toHaveAttribute("data-ready", "true");

    await expect(page.getByTestId("editor-placeholder")).toBeVisible();
  });
});
