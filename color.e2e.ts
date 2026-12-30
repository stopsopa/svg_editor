/**
 * E2E of color.html - case study of color.lib.ts: the swatches, the colour dialog and the text field.
 *   - K1 one swatch per colour of the drawing, however it is written; presets only for colours not used yet
 *   - K2 picking a colour of the drawing writes it in the notation of the file
 *   - K3 none and currentColor are choices of their own; the current one is marked
 *   - K4 the colour dialog is dimmed for what it cannot show and writes only what is chosen in it
 *   - K5 text which is not a colour is refused at the field
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test color.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test color.e2e.ts -g "K4"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test color.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const swatch = (page: Page, text: string) => page.locator(`[data-testid^="co-swatch-"][data-text="${text}"]`);

const text = async (page: Page): Promise<string> => {
  const value = await page.getByTestId("co-source").textContent();

  return value || "";
};

test.describe("color.e2e.ts", () => {
  test("K1: one swatch per colour, the drawing's colours first, presets only for what is not used yet", async ({ page }) => {
    await openPage(page, "/color.html");

    const list = await page.locator('[data-testid^="co-swatch-"]').evaluateAll((buttons) => buttons.map((button) => `${button.getAttribute("data-text")}:${button.getAttribute("data-from")}`));

    // red is written in three ways in the file: one swatch, in the notation seen first, most used first.
    // white is a stop of the gradient: used, so the preset #ffffff is not listed again
    expect(list).toEqual(["none:special", "currentColor:special", "red:used", "#8ab4f8:used", "#ffffff:used", "#1a73e8:used", "url(#sky):used", "#000000:preset"]);

    await expect(swatch(page, "red")).toHaveAttribute("data-key", "#ff0000");

    await expect(swatch(page, "red")).toHaveAttribute("aria-label", "red, used 3 times");

    // the circle is blue: its swatch is the marked one
    await expect(swatch(page, "#1a73e8")).toHaveAttribute("aria-pressed", "true");

    await expect(swatch(page, "red")).toHaveAttribute("aria-pressed", "false");
  });

  test("K2: picking a colour of the drawing writes it as the file writes it", async ({ page }) => {
    await openPage(page, "/color.html");

    await swatch(page, "red").click();

    await expect(page.getByTestId("co-written")).toHaveText("red");

    await expect(page.getByTestId("co-painted")).toHaveText("rgb(255, 0, 0)");

    expect(await text(page)).toContain('<circle id="blue" cx="35" cy="48" r="16" fill="red"/>');

    await expect(swatch(page, "red")).toHaveAttribute("aria-pressed", "true");

    await expect(swatch(page, "red")).toHaveAttribute("aria-label", "red, used 4 times");

    // blue is no longer used by anything: its swatch is gone
    await expect(swatch(page, "#1a73e8")).toHaveCount(0);

    // the field shows what is written
    await expect(page.getByTestId("co-text")).toHaveValue("red");
  });

  test("K3: none and currentColor are written as the words they are", async ({ page }) => {
    await openPage(page, "/color.html");

    await swatch(page, "none").click();

    await expect(page.getByTestId("co-written")).toHaveText("none");

    await expect(page.getByTestId("co-painted")).toHaveText("none");

    await expect(swatch(page, "none")).toHaveAttribute("aria-pressed", "true");

    await swatch(page, "currentColor").click();

    expect(await text(page)).toContain('<circle id="blue" cx="35" cy="48" r="16" fill="currentColor"/>');

    await expect(swatch(page, "currentColor")).toHaveAttribute("aria-pressed", "true");

    await expect(swatch(page, "none")).toHaveAttribute("aria-pressed", "false");
  });

  test("K4: the colour dialog is dimmed for what it cannot show, and writes only what is chosen in it", async ({ page }) => {
    await openPage(page, "/color.html");

    const dialog = page.getByTestId("co-dialog");

    // an opaque colour: shown
    await expect(dialog).toHaveValue("#1a73e8");

    await expect(dialog).not.toHaveAttribute("data-unknown");

    // a gradient: nothing true to show
    await page.getByTestId("co-target-sky").click();

    await expect(dialog).toHaveAttribute("data-unknown", "");

    await expect(page.getByTestId("co-written")).toHaveText("url(#sky)");

    // looking at it changed nothing
    await expect(page.getByTestId("co-picks")).toHaveText("0");

    expect(await text(page)).toContain('<rect id="sky" x="70" y="30" width="36" height="36" fill="url(#sky)"/>');

    // a colour chosen in the dialog (what the browser fires when it is closed with a choice)
    await dialog.evaluate((element) => {
      const input = element as HTMLInputElement;

      input.value = "#00aa00";

      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(await text(page)).toContain('<rect id="sky" x="70" y="30" width="36" height="36" fill="#00aa00"/>');

    await expect(dialog).not.toHaveAttribute("data-unknown");

    // the square painted by default: black is its real colour, shown as such
    await page.getByTestId("co-target-plain").click();

    await expect(dialog).toHaveValue("#000000");

    await expect(dialog).not.toHaveAttribute("data-unknown");

    await expect(page.getByTestId("co-written")).toHaveText("(nothing)");
  });

  test("K5: any css colour can be typed and is written as typed; what is not a colour is refused", async ({ page }) => {
    await openPage(page, "/color.html");

    const field = page.getByTestId("co-text");

    await expect(field).toHaveValue("#1a73e8");

    await field.fill("rgb(0 128 0 / 50%)");

    await field.blur();

    expect(await text(page)).toContain('fill="rgb(0 128 0 / 50%)"/>');

    await expect(page.getByTestId("co-painted")).toHaveText("rgba(0, 128, 0, 0.5)");

    // half transparent: the dialog cannot show it
    await expect(page.getByTestId("co-dialog")).toHaveAttribute("data-unknown", "");

    const before = await text(page);

    await field.fill("wat");

    await field.blur();

    await expect(page.getByTestId("co-error")).toHaveText('"wat" is not a colour');

    expect(await text(page)).toBe(before);

    await expect(page.getByTestId("co-picks")).toHaveText("1");

    await field.fill("hotpink");

    await field.blur();

    await expect(page.getByTestId("co-error")).toHaveText("");

    await expect(page.getByTestId("co-written")).toHaveText("hotpink");
  });
});
