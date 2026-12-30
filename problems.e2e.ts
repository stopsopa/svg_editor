/**
 * E2E of problems.html - case study of problems.lib.ts: the live list of what is wrong with the document
 * and the label of its tab. Checks the icon and count for errors and warnings (red wins over amber),
 * that entries appear and disappear with the problems, the position of an xml error and the jump to it,
 * and that reporting never moves the focus.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test problems.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test problems.e2e.ts -g "red wins"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test problems.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

test.describe("problems.e2e.ts", () => {
  test("clean document: no icon, empty list", async ({ page }) => {
    await openPage(page, "/problems.html");

    await expect(page.getByTestId("pr-tab")).toHaveText("Problems");

    await expect(page.getByTestId("pr-tab")).toHaveAttribute("data-worst", "none");

    await expect(page.getByTestId("pr-tab-icon")).toHaveCount(0);

    await expect(page.getByTestId("pr-empty")).toBeVisible();
  });

  test("broken xml: red icon with count, entry with position, jump selects that line", async ({ page }) => {
    await openPage(page, "/problems.html");

    await page.getByTestId("pr-break").click();

    await expect(page.getByTestId("pr-tab")).toHaveAttribute("data-worst", "error");

    await expect(page.getByTestId("pr-tab-icon")).toHaveAttribute("data-severity", "error");

    await expect(page.getByTestId("pr-tab-count")).toHaveText("1");

    // the icon is really painted red
    await expect(page.getByTestId("pr-tab-icon")).toHaveCSS("background-color", "rgb(217, 48, 37)");

    await expect(page.getByTestId("pr-entry-0")).toHaveAttribute("data-severity", "error");

    await expect(page.getByTestId("pr-entry-0")).toHaveAttribute("data-source", "xml");

    // the circle left open on line 4 is noticed where its group is closed: line 5
    await expect(page.getByTestId("pr-jump-0")).toHaveText(/^5:\d+$/);

    await page.getByTestId("pr-jump-0").click();

    await expect(page.getByTestId("pr-input")).toHaveAttribute("data-jumped-line", "5");

    const selected = await page.getByTestId("pr-input").evaluate((element) => {
      const input = element as HTMLTextAreaElement;

      return input.value.slice(input.selectionStart, input.selectionEnd);
    });

    expect(selected).toBe("  </g>");

    await expect(page.getByTestId("pr-input")).toBeFocused();
  });

  test("fixing the text removes the entry and the icon", async ({ page }) => {
    await openPage(page, "/problems.html");

    await page.getByTestId("pr-break").click();

    await expect(page.getByTestId("pr-tab-count")).toHaveText("1");

    const text = await page.getByTestId("pr-input").inputValue();

    await page.getByTestId("pr-input").fill(text.replace('r="3">', 'r="3"/>'));

    await expect(page.getByTestId("pr-tab")).toHaveAttribute("data-worst", "none");

    await expect(page.getByTestId("pr-tab-icon")).toHaveCount(0);

    await expect(page.getByTestId("pr-empty")).toBeVisible();
  });

  test("hostile content: amber icon, one warning per kind of removed thing, program specific ones summed", async ({ page }) => {
    await openPage(page, "/problems.html");

    await page.getByTestId("pr-hostile").click();

    await expect(page.getByTestId("pr-tab")).toHaveAttribute("data-worst", "warning");

    await expect(page.getByTestId("pr-tab-icon")).toHaveCSS("background-color", "rgb(232, 113, 10)");

    await expect(page.getByTestId("pr-tab-count")).toHaveText("3");

    await expect(page.getByTestId("pr-list")).toContainText("removed <script>");

    await expect(page.getByTestId("pr-list")).toContainText("removed attribute onclick on <rect>");

    await expect(page.getByTestId("pr-list")).toContainText(/removed \d+ program specific attributes/);

    // warnings have no position to jump to
    await expect(page.locator('[data-testid^="pr-jump-"]')).toHaveCount(0);
  });

  test("red wins over amber, errors are listed first", async ({ page }) => {
    await openPage(page, "/problems.html");

    await page.getByTestId("pr-long").click();

    await expect(page.getByTestId("pr-tab")).toHaveAttribute("data-worst", "warning");

    await expect(page.getByTestId("pr-tab-count")).toHaveText("1");

    await page.getByTestId("pr-break").click();

    await expect(page.getByTestId("pr-tab")).toHaveAttribute("data-worst", "error");

    await expect(page.getByTestId("pr-tab-count")).toHaveText("1");

    await expect(page.getByTestId("pr-entry-0")).toHaveAttribute("data-severity", "error");

    await expect(page.getByTestId("pr-entry-1")).toHaveAttribute("data-source", "url");

    await page.getByTestId("pr-reset").click();

    await expect(page.getByTestId("pr-tab")).toHaveAttribute("data-worst", "none");
  });

  test("a problem appearing while typing does not move the focus", async ({ page }) => {
    await openPage(page, "/problems.html");

    const checked = Number(await page.getByTestId("pr-input").getAttribute("data-checked"));

    await page.getByTestId("pr-input").click();

    await page.keyboard.press("End");

    await page.keyboard.type("<");

    await expect(page.getByTestId("pr-input")).toHaveAttribute("data-checked", String(checked + 1));

    await expect(page.getByTestId("pr-tab")).toHaveAttribute("data-worst", "error");

    await expect(page.getByTestId("pr-input")).toBeFocused();

    await page.keyboard.press("Backspace");

    await expect(page.getByTestId("pr-tab")).toHaveAttribute("data-worst", "none");
  });
});
