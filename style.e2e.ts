/**
 * E2E of style.html - case study of style.lib.ts: the panel of stroke and fill.
 *   - the panel shows what the shape is painted with, presets of the config, the source of each value
 *   - Y6 a value coming from the group is named as such; a change gives the shape its own value and leaves
 *     the group alone; reset goes back
 *   - Y4 stepping the width; Y3 values out of range are refused
 *   - Y2 a solid line removes the dashes, or says none when a parent gives dashes
 *   - Y1 two shapes with different values: marked mixed, a change applies to both as one step
 *   - Y5 an image gets no paint controls; of a mixed selection only the shapes are changed
 *   - colours are picked through the picker and written in the notation of the file
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test style.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test style.e2e.ts -g "Y2"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test style.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const text = async (page: Page): Promise<string> => {
  const value = await page.getByTestId("st-source").textContent();

  return value || "";
};

// what the browser really paints
const painted = (page: Page, id: string, name: string): Promise<string> =>
  page.getByTestId("st-canvas").evaluate((host, [css, property]) => getComputedStyle((host.shadowRoot as ShadowRoot).querySelector(css) as Element).getPropertyValue(property), [`#${id}`, name]);

const CIRCLE = '<circle id="circle" cx="40" cy="45" r="28" fill="#fdd663" stroke="#202124" stroke-width="2"/>';

const GROUP = '<g id="frame" stroke="#1a73e8" stroke-width="3" stroke-dasharray="1 3" stroke-linecap="round">';

test.describe("style.e2e.ts", () => {
  test("the panel shows how the shape is painted, with the presets of the config and the source of each value", async ({ page }) => {
    await openPage(page, "/style.html");

    await expect(page.getByTestId("st-panel")).toHaveAttribute("data-count", "1");

    await expect(page.getByTestId("st-stroke-width")).toHaveValue("2");

    await expect(page.getByTestId("st-width-2")).toHaveAttribute("aria-pressed", "true");

    await expect(page.getByTestId("st-width-3")).toHaveAttribute("aria-pressed", "false");

    await expect(page.getByTestId("st-source-stroke-width")).toHaveText("own");

    // nothing said about caps or dashes: the defaults of svg
    await expect(page.getByTestId("st-source-stroke-linecap")).toHaveText("default");

    await expect(page.getByTestId("st-linecap-butt")).toHaveAttribute("aria-pressed", "true");

    await expect(page.getByTestId("st-dash-0")).toHaveAttribute("aria-pressed", "true");

    await expect(page.getByTestId("st-opacity")).toHaveValue("1");

    // every width of config.json is offered
    const config = await page.evaluate(async () => {
      const response = await fetch("./config.json");

      return response.json();
    });

    for (const width of config.stroke.widths) {
      await expect(page.getByTestId(`st-width-${width}`)).toHaveCount(1);
    }

    // the fill is the marked swatch, in the notation of the file
    await expect(page.locator('[data-testid^="st-fill-swatch-"][aria-pressed="true"]')).toHaveAttribute("data-text", "#fdd663");
  });

  test("Y6: a value of the group is named as such; a change is the shape's own; reset goes back", async ({ page }) => {
    await openPage(page, "/style.html");

    await page.getByTestId("st-select-square").click();

    await expect(page.getByTestId("st-stroke-width")).toHaveValue("3");

    await expect(page.getByTestId("st-source-stroke-width")).toHaveText("inherited from <g#frame>");

    await expect(page.getByTestId("st-source-stroke")).toHaveText("inherited from <g#frame>");

    await expect(page.getByTestId("st-linecap-round")).toHaveAttribute("aria-pressed", "true");

    // nothing of its own to reset
    await expect(page.getByTestId("st-reset-stroke-width")).toBeDisabled();

    await page.getByTestId("st-width-6").click();

    expect(await painted(page, "square", "stroke-width")).toBe("6px");

    expect(await text(page)).toContain('<rect id="square" x="85" y="20" width="50" height="50" fill="none" stroke-width="6"/>');

    // the group still says 3
    expect(await text(page)).toContain(GROUP);

    await expect(page.getByTestId("st-source-stroke-width")).toHaveText("own");

    await page.getByTestId("st-reset-stroke-width").click();

    expect(await painted(page, "square", "stroke-width")).toBe("3px");

    expect(await text(page)).toContain('<rect id="square" x="85" y="20" width="50" height="50" fill="none"/>');

    await expect(page.getByTestId("st-source-stroke-width")).toHaveText("inherited from <g#frame>");
  });

  test("Y4 and Y3: stepping the width stays clean and stops at zero; wrong values are refused", async ({ page }) => {
    await openPage(page, "/style.html");

    await page.getByTestId("st-width-more").click();

    await expect(page.getByTestId("st-stroke-width")).toHaveValue("2.5");

    expect(await text(page)).toContain('stroke-width="2.5"/>');

    for (let index = 0; index < 7; index += 1) {
      await page.getByTestId("st-width-less").click();
    }

    await expect(page.getByTestId("st-stroke-width")).toHaveValue("0");

    expect(await text(page)).toContain('stroke-width="0"/>');

    // a free value
    await page.getByTestId("st-stroke-width").fill("1.25");

    await page.getByTestId("st-stroke-width").blur();

    expect(await painted(page, "circle", "stroke-width")).toBe("1.25px");

    // off the grid of steps: the next line of it
    await page.getByTestId("st-width-more").click();

    await expect(page.getByTestId("st-stroke-width")).toHaveValue("1.5");

    const before = await text(page);

    await page.getByTestId("st-stroke-width").fill("-1");

    await page.getByTestId("st-stroke-width").blur();

    await expect(page.getByTestId("st-warning")).toHaveText("width is a number, 0 or more");

    expect(await text(page)).toBe(before);

    // the field shows the real value again
    await expect(page.getByTestId("st-stroke-width")).toHaveValue("1.5");

    await page.getByTestId("st-opacity").fill("5");

    await page.getByTestId("st-opacity").blur();

    await expect(page.getByTestId("st-warning")).toHaveText("opacity is a number from 0 to 1");

    expect(await text(page)).toBe(before);

    await page.getByTestId("st-opacity").fill("0.5");

    await page.getByTestId("st-opacity").blur();

    expect(await painted(page, "circle", "opacity")).toBe("0.5");

    await expect(page.getByTestId("st-warning")).toHaveText("");
  });

  test("Y2: a solid line is no declaration; under a parent with dashes it is none", async ({ page }) => {
    await openPage(page, "/style.html");

    await page.getByTestId("st-dash-4 2").click();

    expect(await text(page)).toContain('stroke-width="2" stroke-dasharray="4 2"/>');

    await expect(page.getByTestId("st-dash-4 2")).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("st-dash-0").click();

    // gone, not empty
    expect(await text(page)).toContain(CIRCLE);

    expect(await text(page)).not.toContain('stroke-dasharray=""');

    // the square gets dashes from its group
    await page.getByTestId("st-select-square").click();

    await expect(page.getByTestId("st-dash-1 3")).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("st-dash-0").click();

    expect(await painted(page, "square", "stroke-dasharray")).toBe("none");

    expect(await text(page)).toContain('<rect id="square" x="85" y="20" width="50" height="50" fill="none" stroke-dasharray="none"/>');

    expect(await text(page)).toContain(GROUP);

    await expect(page.getByTestId("st-dash-0")).toHaveAttribute("aria-pressed", "true");
  });

  test("Y1: shapes with different values are marked mixed; a change gives all of them the value", async ({ page }) => {
    await openPage(page, "/style.html");

    await page.getByTestId("st-select-both").click();

    await expect(page.getByTestId("st-panel")).toHaveAttribute("data-count", "2");

    await expect(page.getByTestId("st-row-stroke-width")).toHaveAttribute("data-mixed", "true");

    await expect(page.getByTestId("st-stroke-width")).toHaveValue("");

    await expect(page.getByTestId("st-stroke-width")).toHaveAttribute("placeholder", "mixed");

    await expect(page.getByTestId("st-source-stroke-width")).toHaveText("from different places");

    // no preset pretends to be the current one
    await expect(page.locator('[data-testid^="st-width-"][aria-pressed="true"]')).toHaveCount(0);

    // what they share is shown as usual
    await expect(page.getByTestId("st-row-opacity")).toHaveAttribute("data-mixed", "false");

    await page.getByTestId("st-width-4").click();

    expect(await painted(page, "circle", "stroke-width")).toBe("4px");

    expect(await painted(page, "square", "stroke-width")).toBe("4px");

    await expect(page.getByTestId("st-row-stroke-width")).toHaveAttribute("data-mixed", "false");

    await expect(page.getByTestId("st-stroke-width")).toHaveValue("4");

    await page.getByTestId("st-linejoin-bevel").click();

    expect(await painted(page, "circle", "stroke-linejoin")).toBe("bevel");

    expect(await painted(page, "square", "stroke-linejoin")).toBe("bevel");
  });

  test("Y5: an image gets no paint controls; of a mixed selection only the shapes are changed", async ({ page }) => {
    await openPage(page, "/style.html");

    await page.getByTestId("st-select-image").click();

    await expect(page.getByTestId("st-empty")).toHaveText("No paint properties for this selection: it is edited in the source.");

    await expect(page.getByTestId("st-stroke-width")).toHaveCount(0);

    await page.getByTestId("st-select-mixed").click();

    await expect(page.getByTestId("st-empty")).toHaveText("Applies to 1 of 2 selected: the others have no paint tools.");

    await page.getByTestId("st-width-8").click();

    expect(await painted(page, "circle", "stroke-width")).toBe("8px");

    // not a character of the image changed
    expect(await text(page)).toMatch(/<image id="image" x="150" y="20" width="50" height="50" preserveAspectRatio="none" href="[^"]+"\/>/);

    await page.getByTestId("st-select-none").click();

    await expect(page.getByTestId("st-empty")).toHaveText("Select a shape to see how it is painted.");
  });

  test("colours are picked through the picker: a colour of the drawing in its notation, none, a typed one", async ({ page }) => {
    await openPage(page, "/style.html");

    // the blue of the group is a colour of the drawing
    await page.locator('[data-testid^="st-stroke-swatch-"][data-text="#1a73e8"]').click();

    expect(await text(page)).toContain('fill="#fdd663" stroke="#1a73e8" stroke-width="2"/>');

    await page.locator('[data-testid^="st-fill-swatch-"][data-text="none"]').click();

    expect(await painted(page, "circle", "fill")).toBe("none");

    await page.getByTestId("st-fill-text").fill("teal");

    await page.getByTestId("st-fill-text").blur();

    expect(await text(page)).toContain('<circle id="circle" cx="40" cy="45" r="28" fill="teal" stroke="#1a73e8" stroke-width="2"/>');

    await page.getByTestId("st-fill-rule-evenodd").click();

    expect(await painted(page, "circle", "fill-rule")).toBe("evenodd");

    await page.getByTestId("st-reset-fill-rule").click();

    expect(await painted(page, "circle", "fill-rule")).toBe("nonzero");
  });
});
