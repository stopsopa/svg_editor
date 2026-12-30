/**
 * E2E of the whole editor (index.html): the flows which exist only once everything is assembled
 * (PLAN.md section 9, P10). Every module has its own tests on its own page; here they are used together,
 * the way a person works:
 *   1. a pasted icon is edited, undone, redone, and survives a reload through the link
 *   2. round trips: download and open again, copy SVG and paste on the canvas, copy link and open it
 *   3. shortcuts across panels: keys act on the canvas, are text in the source pane and in fields
 *   4. a whole session (draw, convert, edit anchors, paint, gradient, effect, combine) ends in a file
 *      which holds nothing of the editor and opens again as the same file
 *   5. picture level: a file which went through the editor without an edit is drawn pixel for pixel
 *      as before
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test flows.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test flows.e2e.ts -g "round trips"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test flows.e2e.ts --debug
 */
import fs from "node:fs";

import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { editorOpen, editorPoint, editorText, openPage, pixelDifference } from "./e2e.helpers.ts";

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">\n  <path id="roof" d="M3 11 L12 3 L21 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>\n  <rect id="wall" x="6" y="11" width="12" height="9" fill="#fbbc04"/>\n  <rect id="door" x="10" y="14" width="4" height="6" fill="#1a73e8"/>\n</svg>';

async function clickAt(page: Page, selector: string, x: number, y: number): Promise<void> {
  const point = await editorPoint(page, selector, { x, y });

  await page.mouse.click(point.x, point.y);
}

async function dragBetween(page: Page, selector: string, from: [number, number], to: [number, number]): Promise<void> {
  const a = await editorPoint(page, selector, { x: from[0], y: from[1] });

  const b = await editorPoint(page, selector, { x: to[0], y: to[1] });

  await page.mouse.move(a.x, a.y);

  await page.mouse.down();

  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });

  await page.mouse.move(b.x, b.y, { steps: 3 });

  await page.mouse.up();
}

/**
 * Waits until the link carries exactly that document.
 */
async function linkHolds(page: Page, text: string): Promise<void> {
  const packed = await page.evaluate((value) => (window as unknown as { LZString: { compressToEncodedURIComponent: (input: string) => string } }).LZString.compressToEncodedURIComponent(value), text);

  await expect.poll(() => new URL(page.url()).searchParams.get("svg")).toBe(decodeURIComponent(packed));
}

test.describe("flows.e2e.ts", () => {
  test("1. a pasted icon is edited with the node tool, undone, redone, and survives a reload through the link", async ({ page }) => {
    await openPage(page, "/index.html");

    await editorOpen(page, ICON);

    // the roof: double click opens its anchors
    await clickAt(page, "#roof", 7.5, 7);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "roof");

    await page.waitForTimeout(400);

    const onRoof = await editorPoint(page, "#roof", { x: 7.5, y: 7 });

    await page.mouse.dblclick(onRoof.x, onRoof.y);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "node");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-editing", "roof");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-anchors", "3");

    // the top of the roof one unit higher
    await dragBetween(page, "#roof", [12, 3], [12, 2]);

    const edited = await editorText(page);

    expect(edited).toContain('<path id="roof" d="M3 11 L12 2 L21 11"');

    // everything else of the file is untouched, character for character
    expect(edited).toBe(ICON.replace("L12 3 L21 11", "L12 2 L21 11"));

    await page.keyboard.press("ControlOrMeta+Z");

    expect(await editorText(page)).toBe(ICON);

    await page.keyboard.press("ControlOrMeta+Shift+Z");

    expect(await editorText(page)).toBe(edited);

    // the link is the backup: a reload gives the edited icon, with nothing to undo
    await linkHolds(page, edited);

    await page.reload();

    await expect(page.locator("body")).toHaveAttribute("data-ready", "true");

    expect(await editorText(page)).toBe(edited);

    await expect(page.getByTestId("undo")).toBeDisabled();

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");
  });

  test("2. round trips: download and open again, copy SVG and paste on the canvas, copy link and open it", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    await openPage(page, "/index.html");

    await editorOpen(page, ICON);

    // a change, so that what travels is not what was typed
    await clickAt(page, "#door", 12, 17);

    await page.locator('[data-testid^="paint-fill-swatch-"][data-text="#fbbc04"]').click();

    const drawing = await editorText(page);

    expect(drawing).toContain('<rect id="door" x="10" y="14" width="4" height="6" fill="#fbbc04"/>');

    // download
    const waiting = page.waitForEvent("download");

    await page.getByTestId("file-download").click();

    const download = await waiting;

    const saved = fs.readFileSync(await download.path(), "utf8");

    expect(saved).toBe(drawing);

    // a new empty document, then the saved file again
    await page.getByTestId("file-new").click();

    await page.getByTestId("file-create").click();

    await page.getByTestId("file-confirm-yes").click();

    expect(await editorText(page)).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"/>');

    await page.getByTestId("file-input").setInputFiles({ name: download.suggestedFilename(), mimeType: "image/svg+xml", buffer: Buffer.from(saved) });

    await expect.poll(() => editorText(page)).toBe(drawing);

    // copy SVG, empty the document, paste on the canvas
    await page.getByTestId("file-copy-svg").click();

    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(drawing);

    await page.getByTestId("file-new").click();

    await page.getByTestId("file-create").click();

    await page.getByTestId("file-confirm-yes").click();

    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await page.keyboard.press("ControlOrMeta+V");

    await expect.poll(() => editorText(page)).toBe(drawing);

    // copy link, open it in another tab
    await page.getByTestId("file-copy-link").click();

    const link = await page.evaluate(() => navigator.clipboard.readText());

    const other = await context.newPage();

    await openPage(other, link);

    expect(await editorText(other)).toBe(drawing);

    await other.close();

    // every way in was a step (the fill, new, open, new, paste): undo walks back to the icon which was typed
    for (let step = 0; step < 5; step += 1) {
      await page.getByTestId("undo").click();
    }

    expect(await editorText(page)).toBe(ICON);
  });

  test("3. shortcuts across panels: keys act on the canvas, and are text in the source pane and in fields", async ({ page }) => {
    await openPage(page, "/index.html");

    await editorOpen(page, ICON);

    // in the source pane: letters are letters. "v", "p", "r" and Backspace change the text, not the tool
    await page.locator("#source .ace_content").click();

    await page.keyboard.press("ControlOrMeta+End");

    // in front of the closing tag: what stands after the root element is not part of the drawing
    for (let index = 0; index < "</svg>".length; index += 1) {
      await page.keyboard.press("ArrowLeft");
    }

    // a pause ends a burst of typing: what is typed now is a step of its own
    await page.waitForTimeout(750);

    const applied = Number(await page.getByTestId("canvas").getAttribute("data-applied"));

    await page.keyboard.type('<g id="vpr"/>');

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-applied", String(applied + 1));

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "select");

    expect(await editorText(page)).toBe(ICON.replace("</svg>", '<g id="vpr"/></svg>'));

    // undo from the source pane is the shared undo
    await page.keyboard.press("ControlOrMeta+Z");

    expect(await editorText(page)).toBe(ICON);

    // in a field of the panel: the same
    await page.getByTestId("doc-width").click();

    await page.keyboard.type("24");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "select");

    await page.getByTestId("doc-width").fill("");

    await page.getByTestId("doc-width").blur();

    // on the canvas: tools by keys, one after another
    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    for (const [key, tool, draw] of [
      ["KeyP", "draw", "pen"],
      ["KeyR", "draw", "rect"],
      ["KeyE", "draw", "ellipse"],
      ["KeyL", "draw", "line"],
      ["KeyT", "draw", "text"],
      ["KeyA", "node", ""],
      ["KeyV", "select", ""],
    ]) {
      await page.keyboard.press(key);

      await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", tool);

      await expect(page.getByTestId("canvas")).toHaveAttribute("data-draw", draw);
    }

    // select, duplicate, group, step back, all by keys
    await clickAt(page, "#door", 12, 17);

    await page.keyboard.press("ControlOrMeta+D");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "door-2");

    await page.keyboard.press("ControlOrMeta+A");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "roof wall door door-2");

    await page.keyboard.press("ControlOrMeta+G");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "<g>");

    await page.keyboard.press("Escape");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "");

    // the Shortcuts tab opened by key lists what was just used, with the select tool on top
    await page.keyboard.press("Shift+Slash");

    await expect(page.getByTestId("panel-shortcuts")).toBeVisible();

    await expect(page.locator('[data-testid^="shortcut-section-"]').first()).toHaveAttribute("data-context", "select");

    for (const id of ["duplicate", "group", "selectAll", "toolPen", "undo"]) {
      await expect(page.getByTestId(`shortcut-row-${id}`)).toHaveCount(1);
    }

    // two steps were made on the canvas: undone by keys, the icon is back
    await page.keyboard.press("ControlOrMeta+Z");

    await page.keyboard.press("ControlOrMeta+Z");

    expect(await editorText(page)).toBe(ICON);
  });

  test("4. a whole session ends in a file which holds nothing of the editor and opens again as the same file", async ({ page }) => {
    await openPage(page, "/index.html");

    await editorOpen(page, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"></svg>');

    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    // a rectangle and an ellipse overlapping it
    await page.keyboard.press("KeyR");

    await dragBetween(page, "svg svg svg", [8, 8], [32, 32]);

    await page.keyboard.press("KeyE");

    await dragBetween(page, "svg svg svg", [20, 20], [44, 44]);

    expect(await editorText(page)).toContain('<rect fill="none" stroke="currentColor" stroke-width="1" x="8" y="8" width="24" height="24"/><ellipse fill="none" stroke="currentColor" stroke-width="1" cx="32" cy="32" rx="12" ry="12"/>');

    // both selected, united into one shape
    await page.keyboard.press("KeyV");

    await page.keyboard.press("ControlOrMeta+A");

    await page.getByTestId("bool-union").click();

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "<path>");

    // paint: a fill, a thicker stroke, then the fill as a gradient, and a shadow
    await page.locator('[data-testid^="paint-fill-swatch-"][data-text="#ffffff"]').click();

    await page.getByTestId("paint-fill-text").fill("#34a853");

    await page.getByTestId("paint-fill-text").blur();

    await page.getByTestId("paint-width-2").click();

    await page.getByTestId("gradient-kind-linear").click();

    await page.getByTestId("effect-preset-shadow").click();

    // a text on top
    await page.getByTestId("tool-text").click();

    await clickAt(page, "svg svg svg", 6, 44);

    await page.keyboard.type("Hi & <bye>");

    await page.keyboard.press("ControlOrMeta+Enter");

    await page.getByTestId("tool-select").click();

    const result = await editorText(page);

    // what a file needs, and nothing the editor uses for itself
    expect(result).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 48 48"><defs>/);

    expect(result).toContain('<linearGradient id="linear"><stop offset="0" stop-color="#34a853"/><stop offset="1" stop-color="#ffffff"/></linearGradient>');

    expect(result).toContain("<feDropShadow ");

    expect(result).toContain('fill="url(#linear)"');

    expect(result).toContain('filter="url(#shadow)"');

    expect(result).toContain(">Hi &amp; &lt;bye&gt;</text>");

    for (const foreign of ["data-testid", "data-layer", "data-mark", "contenteditable", "<script", " style=", "editor-", "selection-outline"]) {
      expect(result, foreign).not.toContain(foreign);
    }

    // it is a file a browser reads: parsed again and written again it is the same text
    const again = await page.evaluate((text) => {
      const parsed = new DOMParser().parseFromString(text, "image/svg+xml");

      return parsed.querySelector("parsererror") === null ? new XMLSerializer().serializeToString(parsed.documentElement) : "not xml";
    }, result);

    expect(again).toBe(result);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");

    // opened as a file in a fresh editor: nothing is removed by the sanitiser, nothing changes
    const fresh = await page.context().newPage();

    await openPage(fresh, "/index.html");

    await fresh.getByTestId("file-input").setInputFiles({ name: "session.svg", mimeType: "image/svg+xml", buffer: Buffer.from(result) });

    await expect.poll(() => editorText(fresh)).toBe(result);

    await expect(fresh.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");

    await fresh.close();

    // and every step of the session can be taken back, down to the empty document
    let steps = 0;

    while (await page.getByTestId("undo").isEnabled()) {
      await page.getByTestId("undo").click();

      steps += 1;
    }

    expect(steps).toBeGreaterThanOrEqual(8);

    expect(await editorText(page)).toContain("M535.6 85.7c-21.9-21.9");
  });

  test("6. what the editor does not keep is said: a comment of a pasted file is removed and reported", async ({ page }) => {
    await openPage(page, "/index.html");

    await editorOpen(page, ICON.replace("<path", "<!-- licence: MIT, by somebody -->\n  <path"));

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "warning");

    await page.getByTestId("tab-problems").click();

    await expect(page.getByTestId("problems-list")).toContainText('removed a comment ("licence: MIT, by somebody"): comments are not kept');

    // the drawing itself is complete
    const kept = await page.getByTestId("artwork").evaluate((host) => (host.shadowRoot as ShadowRoot).querySelectorAll("#roof, #wall, #door").length);

    expect(kept).toBe(3);
  });

  // one file per kind of content the editor meets
  const fixtures: Record<string, string> = {
    "the icon of the brief":
      '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><path fill="currentColor" d="M535.6 85.7c-21.9-21.9-57.3-21.9-79.2 0L432 110.1l97.9 97.9l24.4-24.4c21.9-21.9 21.9-57.3 0-79.2zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.7 15.7-7.4 21.9-13.5L496 241.9L398.1 144zM160 128c-53 0-96 43-96 96v256c0 53 43 96 96 96h256c53 0 96-43 96-96v-96c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7-14.3 32-32 32H160c-17.7 0-32-14.3-32-32V224c0-17.7 14.3-32 32-32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32z"/></svg>',
    "shapes, groups and transforms": ICON.replace('<rect id="door"', '<g transform="translate(2,1) rotate(8 12 17)"><rect id="door"').replace("</svg>", "</g></svg>"),
    "gradient, clip, mask and a rule of a style sheet":
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><style>.warn { fill: #d93025; stroke: #202124 }</style><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8ab4f8"/><stop offset="1" stop-color="#1a73e8" stop-opacity="0.4"/></linearGradient><clipPath id="c"><circle cx="15" cy="20" r="12"/></clipPath><mask id="m"><rect x="30" y="5" width="25" height="30" fill="#ffffff"/><circle cx="42" cy="20" r="6" fill="#000000"/></mask></defs><rect x="2" y="5" width="26" height="30" fill="url(#g)" clip-path="url(#c)"/><rect class="warn" x="30" y="5" width="25" height="30" mask="url(#m)"/></svg>',
    "text, arcs and a filter":
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 40"><defs><filter id="f" filterUnits="userSpaceOnUse" x="0" y="0" width="80" height="40"><feDropShadow dx="1" dy="1" stdDeviation="1" flood-color="#000000" flood-opacity="0.5"/></filter></defs><path d="M10 30 A12 12 0 1 1 34 30 Z" fill="#fbbc04" filter="url(#f)"/><text x="40" y="22" font-family="sans-serif" font-size="8">Hel<tspan dy="-3" fill="#d93025">lo</tspan></text></svg>',
  };

  for (const [name, file] of Object.entries(fixtures)) {
    test(`5. picture level: ${name} goes through the editor without an edit and is drawn pixel for pixel as before`, async ({ page }) => {
      await openPage(page, "/index.html");

      await page.getByTestId("file-input").setInputFiles({ name: "fixture.svg", mimeType: "image/svg+xml", buffer: Buffer.from(file) });

      await expect(page.locator("popover-toaster")).toContainText('"fixture.svg" opened');

      const through = await editorText(page);

      // nothing of these files is unsafe: the sanitiser took nothing away
      await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");

      const result = await pixelDifference(page, file, through, { width: 480, height: 320 });

      // the comparison compares something
      expect(result.painted).toBeGreaterThan(1000);

      expect(result.different).toBe(0);
    });
  }
});
