/**
 * E2E of dashboard.html: cards, links, filters. Also the smoke test of the whole setup
 * (typescript output, importmap, classic scripts, CSP).
 *
 * Run all e2e tests:
 *   xx e2e
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test dashboard.e2e.ts
 */
import { expect, test } from "@playwright/test";
import { caseStudies } from "./casestudies.ts";
import { expectNoProblems, openPage } from "./e2e.helpers.ts";

test("every module has a card", async ({ page }) => {
  await openPage(page, "/dashboard.html");

  for (const { slug } of caseStudies) {
    await expect(page.getByTestId(`card-${slug}`)).toBeVisible();
  }

  expectNoProblems(page);
});

test("every open link and error chip leads somewhere", async ({ page }) => {
  for (const { slug, errors, kind, status } of caseStudies) {
    if (kind === "case study" && status !== "todo") {
      await openPage(page, `/${slug}.html`);

      await expect(page.getByTestId("header-dashboard")).toBeVisible();

      for (const { id } of errors) {
        await expect(page.locator(`#${id}`)).toHaveCount(1);
      }

      expectNoProblems(page);
    }
  }
});

test("filters reduce the list and live in the url", async ({ page }) => {
  await openPage(page, "/dashboard.html");

  await page.getByTestId("filter-text").fill("bezier");

  await expect(page.getByTestId("card-bezier")).toBeVisible();
  await expect(page.getByTestId("card-offset")).toHaveCount(0);
  await expect(page).toHaveURL(/q=bezier/);

  await page.goto("/dashboard.html?g=path%20operations");

  await expect(page.getByTestId("card-offset")).toBeVisible();
  await expect(page.getByTestId("card-bezier")).toHaveCount(0);
});

test("packages load natively and CSP blocks inline scripts", async ({ page }) => {
  await openPage(page, "/dashboard.html");

  const names = await page.evaluate(async () => {
    const purify = await import("dompurify");
    const morph = await import("idiomorph");
    return [typeof purify.default.sanitize, typeof morph.Idiomorph.morph];
  });

  expect(names).toEqual(["function", "function"]);

  const ran = await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.injected = true";
    document.head.append(script);
    return "injected" in window;
  });

  expect(ran).toBe(false);
});
