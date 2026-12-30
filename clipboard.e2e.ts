/**
 * E2E of clipboard.html - case study of clipboard.lib.ts, through the real clipboard of the browser.
 *   - copy puts a complete svg on the clipboard; paste adds it aside, selected, as one step
 *   - C1 a copy carries what its elements point to (also through a chain of references); pasted into an
 *     empty drawing the fill is painted
 *   - C2 ids which clash get new names, references inside of the pasted piece follow; a definition which
 *     is already there is not brought twice
 *   - C3 duplicate: the copy stands above its original, moved aside, selected
 *   - cut removes and can be pasted back
 *   - C4 a pasted fragment is cleaned; C5 paste in a field stays text; C6 a whole document is not a fragment
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test clipboard.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test clipboard.e2e.ts -g "C2"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test clipboard.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

async function text(page: Page): Promise<string> {
  const value = await page.getByTestId("cb-text").textContent();

  return value || "";
}

async function select(page: Page, id: string, selected = id): Promise<void> {
  await page.getByTestId("cb-canvas").scrollIntoViewIfNeeded();

  const point = await page.getByTestId("cb-artwork").evaluate((host, css) => {
    const rect = ((host.shadowRoot as ShadowRoot).querySelector(css) as Element).getBoundingClientRect();

    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, `#${id}`);

  await page.mouse.click(point.x, point.y);

  await expect(page.getByTestId("cb-selected")).toHaveText(selected);
}

const clip = (page: Page): Promise<string> => page.evaluate(() => navigator.clipboard.readText());

const CARD = '<rect id="card" x="10" y="10" width="40" height="30" fill="url(#sky)"/>';

const DEFS = '<defs><linearGradient id="sky" href="#base" gradientTransform="rotate(90)"/><linearGradient id="base"><stop offset="0" stop-color="#8ab4f8"/><stop offset="1" stop-color="#1a73e8"/></linearGradient></defs>';

test.describe("clipboard.e2e.ts", () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  });

  test("copy puts a complete svg on the clipboard; paste adds it aside, selected, as one step", async ({ page }) => {
    await openPage(page, "/clipboard.html");

    await select(page, "dot");

    await page.keyboard.press("ControlOrMeta+C");

    const copied = await clip(page);

    expect(copied).toBe('<svg xmlns="http://www.w3.org/2000/svg" data-svg-editor-fragment="1"><circle id="dot" cx="80" cy="25" r="12" fill="#fdd663"/></svg>');

    // copying changes nothing
    await expect(page.getByTestId("cb-commits")).toHaveText("0");

    await page.keyboard.press("ControlOrMeta+V");

    await expect(page.getByTestId("cb-commits")).toHaveText("1");

    // C2 and C3: a new id, moved aside, at the end of the drawing, selected
    expect(await text(page)).toMatch(/<\/g>\s*<circle id="dot-2" cx="80" cy="25" r="12" fill="#fdd663" transform="translate\(10,10\)"\/><\/svg>$/);

    await expect(page.getByTestId("cb-selected")).toHaveText("dot-2");

    await page.keyboard.press("ControlOrMeta+V");

    expect(await text(page)).toContain('<circle id="dot-3" cx="80" cy="25" r="12" fill="#fdd663" transform="translate(10,10)"/></svg>');

    await expect(page.getByTestId("cb-commits")).toHaveText("2");
  });

  test("C1: a copy carries what its elements point to, also through a chain; pasted into an empty drawing it is painted", async ({ page }) => {
    await openPage(page, "/clipboard.html");

    await select(page, "card");

    // "sky" points to "base": both travel
    await expect(page.getByTestId("cb-copy")).toHaveText(`<svg xmlns="http://www.w3.org/2000/svg" data-svg-editor-fragment="1">${DEFS}${CARD}</svg>`);

    await page.keyboard.press("ControlOrMeta+C");

    await page.getByTestId("cb-empty").click();

    expect(await text(page)).not.toContain("linearGradient");

    await page.getByTestId("cb-canvas").click();

    await page.keyboard.press("ControlOrMeta+V");

    expect(await text(page)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 200 120">${DEFS}<rect id="card" x="10" y="10" width="40" height="30" fill="url(#sky)" transform="translate(10,10)"/></svg>`,
    );

    // the fill resolves: the gradient it names exists, with the stops it inherits
    const painted = await page.getByTestId("cb-artwork").evaluate((host) => {
      const shadow = host.shadowRoot as ShadowRoot;

      const fill = getComputedStyle(shadow.querySelector("#card") as Element).fill;

      return `${fill.includes("#sky")}:${shadow.querySelectorAll("linearGradient#sky, linearGradient#base stop").length}`;
    });

    expect(painted).toBe("true:3");
  });

  test("C2: pasted into its own drawing the definitions are reused, not brought twice", async ({ page }) => {
    await openPage(page, "/clipboard.html");

    await select(page, "card");

    await page.keyboard.press("ControlOrMeta+C");

    await page.keyboard.press("ControlOrMeta+V");

    const after = await text(page);

    // one gradient of each name, and the copy points to the one which is there
    expect(after.split('<linearGradient id="sky"').length - 1).toBe(1);

    expect(after.split('<linearGradient id="base"').length - 1).toBe(1);

    expect(after).toContain('<rect id="card-2" x="10" y="10" width="40" height="30" fill="url(#sky)" transform="translate(10,10)"/></svg>');

    // every id is used once
    const ids = [...after.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);

    expect(new Set(ids).size).toBe(ids.length);
  });

  test("C2: a loose piece with an id which is taken gets a new one", async ({ page }) => {
    await openPage(page, "/clipboard.html");

    await page.getByTestId("cb-paste-loose").click();

    expect(await text(page)).toContain('<circle id="dot-2" cx="30" cy="80" r="8" fill="#202124" transform="translate(10,10)"/></svg>');

    await expect(page.getByTestId("cb-selected")).toHaveText("dot-2");
  });

  test("C3: duplicate puts the copy right above its original, aside, selected; a group keeps its inside", async ({ page }) => {
    await openPage(page, "/clipboard.html");

    await select(page, "card");

    await page.getByTestId("cb-duplicate").click();

    await expect(page.getByTestId("cb-selected")).toHaveText("card-2");

    // directly after the original in the file, not at the end
    expect(await text(page)).toMatch(/<rect id="card" [^>]*\/><rect id="card-2" x="10" y="10" width="40" height="30" fill="url\(#sky\)" transform="translate\(10,10\)"\/>\s*<circle id="dot"/);

    // a click on a child takes its group
    await select(page, "left", "pair");

    await page.getByTestId("cb-duplicate").click();

    const after = await text(page);

    // the move goes in front of the transform the group had; ids inside are renamed too
    expect(after).toContain('<g id="pair-2" transform="translate(120,20)">');

    expect(after).toContain('<rect id="left-2" width="12" height="30" fill="#81c995"/>');

    expect(after).toContain('<rect id="right-2" x="16" width="12" height="30" fill="#f28b82"/>');

    await expect(page.getByTestId("cb-commits")).toHaveText("2");
  });

  test("cut removes the selection as one step and it can be pasted back", async ({ page }) => {
    await openPage(page, "/clipboard.html");

    await select(page, "dot");

    await page.keyboard.press("ControlOrMeta+X");

    expect(await text(page)).not.toContain('id="dot"');

    await expect(page.getByTestId("cb-selected")).toHaveText("nothing");

    await expect(page.getByTestId("cb-commits")).toHaveText("1");

    await page.keyboard.press("ControlOrMeta+V");

    // its id is free again
    expect(await text(page)).toContain('<circle id="dot" cx="80" cy="25" r="12" fill="#fdd663" transform="translate(10,10)"/></svg>');

    // nothing selected: copy leaves the clipboard alone
    await page.getByTestId("cb-artwork").click({ position: { x: 590, y: 350 } });

    await expect(page.getByTestId("cb-selected")).toHaveText("nothing");

    const before = await clip(page);

    await page.keyboard.press("ControlOrMeta+C");

    expect(await clip(page)).toBe(before);
  });

  test("C4: what is pasted is cleaned like a file", async ({ page }) => {
    const dialogs: string[] = [];

    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());

      await dialog.dismiss();
    });

    await openPage(page, "/clipboard.html");

    await page.getByTestId("cb-paste-hostile").click();

    const after = await text(page);

    expect(after).toContain('<rect id="gift" x="60" y="70" width="20" height="20" fill="tomato" transform="translate(10,10)"/></svg>');

    expect(after).not.toContain("script");

    expect(after).not.toContain("onclick");

    expect(dialogs).toEqual([]);
  });

  test("C5 and C6: paste in a field stays text; a whole document from elsewhere is not added as a piece", async ({ page }) => {
    await openPage(page, "/clipboard.html");

    const before = await text(page);

    await select(page, "dot");

    await page.keyboard.press("ControlOrMeta+C");

    await page.getByTestId("cb-field").click();

    await page.keyboard.press("ControlOrMeta+V");

    await expect(page.getByTestId("cb-field")).toHaveValue(/data-svg-editor-fragment/);

    expect(await text(page)).toBe(before);

    // copy inside of a field is the field's own too
    await page.getByTestId("cb-field").fill("plain words");

    await page.keyboard.press("ControlOrMeta+A");

    await page.keyboard.press("ControlOrMeta+C");

    expect(await clip(page)).toBe("plain words");

    // a whole document: the clipboard module leaves it (on this page nobody opens it; the editor does)
    await page.evaluate(() => navigator.clipboard.writeText('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect id="other" width="5" height="5"/></svg>'));

    await page.getByTestId("cb-canvas").click();

    await page.keyboard.press("ControlOrMeta+V");

    expect(await text(page)).toBe(before);

    await expect(page.getByTestId("cb-commits")).toHaveText("0");

    // plain words are nothing to paste into a drawing
    await page.evaluate(() => navigator.clipboard.writeText("plain words"));

    await page.keyboard.press("ControlOrMeta+V");

    expect(await text(page)).toBe(before);
  });
});
