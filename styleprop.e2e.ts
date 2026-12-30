/**
 * E2E of styleprop.html - case study of styleprop.lib.ts: where a paint property comes from and where
 * a change of it is written. "really painted" is the computed style asked straight from the browser:
 * the oracle every claim of the module is measured against.
 *   - S1 for every source the panel says what is painted, and names the source
 *   - S2 after "make green" the shape is painted green, whatever its source was
 *   - S3 other members of the class and of the group stay red; the rule and the group are untouched;
 *     each write adds exactly one declaration, in the place the policy names
 *   - S4 currentColor is shown and kept as the keyword
 *   - S5 / S6 the palette has the colours of attributes, styles, rules and stops; one entry per colour,
 *     in the notation first seen
 *   - an !important rule: the write is reported as having no effect
 *   - the naive way (attribute only) fails S1, S2 and S3: the same checks, expected to fail
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test styleprop.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test styleprop.e2e.ts -g "S3"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test styleprop.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const RED = "rgb(255, 0, 0)";

const GREEN = "rgb(24, 128, 56)";

const cell = async (page: Page, column: string, id: string): Promise<string> => {
  const value = await page.getByTestId(`sp-${column}-${id}`).textContent();

  return value || "";
};

const text = async (page: Page): Promise<string> => {
  const value = await page.getByTestId("sp-text").textContent();

  return value || "";
};

// shape -> where its fill comes from at the start
const sources: Record<string, { source: string; written: string; painted: string }> = {
  attr: { source: "own", written: "red", painted: RED },
  inline: { source: "own", written: "red", painted: RED },
  rule: { source: "from rule .warn (2 shapes)", written: "red", painted: RED },
  child: { source: "inherited from <g#group>", written: "red", painted: RED },
  plain: { source: "default", written: "(nothing)", painted: "rgb(0, 0, 0)" },
};

test.describe("styleprop.e2e.ts", () => {
  test("S1: for every source the panel says what is painted and where it comes from", async ({ page }) => {
    await openPage(page, "/styleprop.html");

    for (const [id, expected] of Object.entries(sources)) {
      expect(await cell(page, "painted", id), id).toBe(expected.painted);

      expect(await cell(page, "panel", id), id).toBe(expected.painted);

      expect(await cell(page, "written", id), id).toBe(expected.written);

      expect(await cell(page, "source", id), id).toBe(expected.source);

      await expect(page.getByTestId(`sp-row-${id}`)).toHaveAttribute("data-agrees", "true");
    }

    // a paint server is reported as written too
    expect(await cell(page, "written", "faded")).toBe("url(#fade)");
  });

  test("S2 and S3: make green paints this shape green, in the place the policy names; nothing else changes", async ({ page }) => {
    await openPage(page, "/styleprop.html");

    const initial = await text(page);

    // shape -> the one piece of text its write adds or changes
    const writes: Record<string, [string, string, string]> = {
      attr: ['<rect id="attr" x="10" y="10" width="30" height="30" fill="red"/>', '<rect id="attr" x="10" y="10" width="30" height="30" fill="#188038"/>', "attribute"],
      inline: ['style="fill: red"/>', 'style="fill: #188038"/>', "inline"],
      rule: ['<rect id="rule" class="warn" x="90" y="10" width="30" height="30"/>', '<rect id="rule" class="warn" x="90" y="10" width="30" height="30" style="fill: #188038"/>', "inline"],
      child: ['<rect id="child" x="130" y="10" width="30" height="30"/>', '<rect id="child" x="130" y="10" width="30" height="30" fill="#188038"/>', "attribute"],
      plain: ['height="30" stroke="#1a73e8"/>', 'height="30" stroke="#1a73e8" fill="#188038"/>', "attribute"],
    };

    let expected = initial;

    for (const [id, [before, after, place]] of Object.entries(writes)) {
      await page.getByTestId(`sp-green-${id}`).click();

      expect(await cell(page, "painted", id), id).toBe(GREEN);

      expect(await cell(page, "panel", id), id).toBe(GREEN);

      expect(await cell(page, "source", id), id).toBe("own");

      await expect(page.getByTestId("sp-warning")).toHaveAttribute("data-wrote", place);

      await expect(page.getByTestId("sp-warning")).toHaveText("");

      // exactly that one piece of the file changed
      expect(expected).toContain(before);

      expected = expected.replace(before, after);

      expect(await text(page), id).toBe(expected);
    }

    // the others using the same rule and the same group are still red
    expect(await cell(page, "painted", "rule2")).toBe(RED);

    expect(await cell(page, "painted", "sibling")).toBe(RED);

    expect(await text(page)).toContain("<style>.warn { fill: red } .locked { fill: red !important }</style>");

    expect(await text(page)).toContain('<g id="group" fill="red">');
  });

  test("reset removes the shape's own declaration: back to the rule, the group or the default", async ({ page }) => {
    await openPage(page, "/styleprop.html");

    const initial = await text(page);

    for (const id of ["rule", "child", "plain"]) {
      await page.getByTestId(`sp-green-${id}`).click();

      expect(await cell(page, "painted", id)).toBe(GREEN);

      await page.getByTestId(`sp-reset-${id}`).click();

      expect(await cell(page, "painted", id)).toBe(sources[id].painted);

      expect(await cell(page, "source", id)).toBe(sources[id].source);
    }

    expect(await text(page)).toBe(initial);
  });

  test("S4: currentColor is shown and kept as the keyword; the canvas previews it with the colour of the config", async ({ page }) => {
    await openPage(page, "/styleprop.html");

    expect(await cell(page, "written", "current")).toBe("currentColor");

    expect(await cell(page, "source", "current")).toBe("own");

    // document.currentColorPreview of config.json: #1f1f1f
    expect(await cell(page, "painted", "current")).toBe("rgb(31, 31, 31)");

    // the keyword is in the file, not the colour it has here
    expect(await text(page)).toContain('fill="currentColor"');

    expect(await text(page)).not.toContain("1f1f1f");

    const entry = page.getByTestId("sp-color-currentColor");

    await expect(entry).toHaveAttribute("data-kind", "currentColor");
  });

  test("S5 and S6: the palette has colours from every place, one entry per colour, in the notation first seen", async ({ page }) => {
    await openPage(page, "/styleprop.html");

    // red: two rules, a stop as #F00, a stop as rgb(), an attribute, an inline style, a group
    const red = page.getByTestId("sp-color-#F00");

    await expect(red).toHaveAttribute("data-key", "#ff0000");

    await expect(red).toHaveAttribute("data-count", "7");

    // no second entry for the same colour written differently
    await expect(page.locator('[data-testid^="sp-color-"][data-key="#ff0000"]')).toHaveCount(1);

    await expect(page.getByTestId("sp-color-#1a73e8")).toHaveAttribute("data-kind", "color");

    await expect(page.getByTestId("sp-color-url(#fade)")).toHaveAttribute("data-kind", "server");

    await expect(page.getByTestId("sp-color-none")).toHaveAttribute("data-kind", "none");

    // a colour which appears with a write gets its entry
    await page.getByTestId("sp-green-plain").click();

    await expect(page.getByTestId("sp-color-#188038")).toHaveAttribute("data-key", "#188038");
  });

  test("a rule marked !important: the write is reported as having no effect", async ({ page }) => {
    await openPage(page, "/styleprop.html");

    expect(await cell(page, "source", "locked")).toBe("from rule .locked (1 shape)");

    await page.getByTestId("sp-green-locked").click();

    await expect(page.getByTestId("sp-warning")).toContainText("the rule .locked is marked !important");

    expect(await cell(page, "painted", "locked")).toBe(RED);
  });

  test("the naive way fails S1, S2 and S3", async ({ page }) => {
    await openPage(page, "/styleprop.html");

    await page.getByTestId("sp-mode-naive").click();

    await expect(page.getByTestId("sp-canvas")).toHaveAttribute("data-mode", "naive");

    // S1: read from the attribute alone, three of the red squares are "black"
    for (const id of ["inline", "rule", "child"]) {
      expect(await cell(page, "painted", id)).toBe(RED);

      expect(await cell(page, "panel", id)).toBe("rgb(0, 0, 0)");

      await expect(page.getByTestId(`sp-row-${id}`)).toHaveAttribute("data-agrees", "false");
    }

    // S2: an attribute written against an inline style and against a rule: the shape stays red
    for (const id of ["inline", "rule"]) {
      await page.getByTestId(`sp-green-${id}`).click();

      expect(await cell(page, "painted", id)).toBe(RED);
    }

    // and the file now says two different things about the same shape
    expect(await text(page)).toContain('style="fill: red" fill="#188038"/>');

    // through the resolver the same two clicks work
    await page.getByTestId("sp-reset").click();

    await page.getByTestId("sp-mode-fixed").click();

    for (const id of ["inline", "rule"]) {
      await page.getByTestId(`sp-green-${id}`).click();

      expect(await cell(page, "painted", id)).toBe(GREEN);
    }
  });
});
