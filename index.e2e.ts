/**
 * E2E of index.html - the editor itself, as far as it is assembled (PLAN.md section 9, P3):
 * the source pane (ace), the document with its live tree, the viewport, the frame border and the Problems tab
 * working together. Typing is done with the real keyboard into the real ace editor.
 * Flows through the finished editor (undo, link, files...) are added as their modules are wired in.
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test index.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test index.e2e.ts -g "broken"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test index.e2e.ts --debug
 */
import fs from "node:fs";

import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

const SMALL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">\n  <rect id="box" x="2" y="2" width="20" height="20" rx="3"/>\n  <circle id="dot" cx="12" cy="12" r="5" fill="white"/>\n</svg>';

async function sourceText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const element = document.getElementById("source") as HTMLElement & { ready: Promise<{ component: { value: string } }> };

    const ready = await element.ready;

    return ready.component.value;
  });
}

/**
 * Replaces the whole text of the source pane the way a user does: select all, type.
 */
async function typeSource(page: Page, text: string): Promise<void> {
  const applied = Number(await page.getByTestId("canvas").getAttribute("data-applied"));

  await page.locator("#source .ace_content").click();

  await page.keyboard.press("ControlOrMeta+A");

  await page.keyboard.insertText(text);

  await expect(page.getByTestId("canvas")).toHaveAttribute("data-applied", String(applied + 1));
}

const TWO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">\n  <path id="wave" d="M10 40 C10 20 30 20 40 40 S70 60 70 40" fill="none" stroke="black" stroke-width="2"/>\n  <path id="tri" d="M70 10 L90 10 L80 25 Z" fill="teal"/>\n</svg>';

const ONE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">\n  <path id="only" d="M70 10 L90 10 L80 25 Z" fill="teal"/>\n</svg>';

const THREE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">\n  <rect id="a" x="5" y="5" width="30" height="30" fill="steelblue"/>\n  <rect id="b" x="20" y="20" width="30" height="30" fill="tomato"/>\n  <g id="grp" transform="translate(70,30)" fill="teal">\n    <circle id="c" r="10"/>\n    <path id="p" d="M-8 5 L8 5" stroke="black" stroke-width="3"/>\n  </g>\n</svg>';

const SEALED =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">\n  <text id="word" x="5 11 17 23 29" y="20" font-size="8">Hello</text>\n  <rect id="beat" x="50" y="10" width="10" height="10" fill="tomato"><animate attributeName="x" values="50;80;50" dur="1s" repeatCount="indefinite"/></rect>\n</svg>';

const CURVED = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">\n  <path id="wave" d="M10 30 C10 10 30 10 30 30 S50 50 50 30 Z" fill="teal"/>\n</svg>';

const CLIPPED =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><defs><clipPath id="cut"><circle id="hole" cx="30" cy="30" r="12"/></clipPath></defs><rect id="pic" x="10" y="10" width="40" height="40" fill="teal" clip-path="url(#cut)"/></svg>';

const MOVED = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">\n  <path id="m" d="M10 10 L30 10 L20 25 Z" fill="teal" transform="translate(5,5)"/>\n</svg>';

type XY = { x: number; y: number };

/**
 * A point given in the units of an element of the drawing, in the window.
 */
async function pointOf(page: Page, selector: string, local: XY): Promise<XY> {
  return page.getByTestId("artwork").evaluate(
    (host, [css, point]) => {
      const element = (host.shadowRoot as ShadowRoot).querySelector(css as string) as SVGGraphicsElement;

      const matrix = element.getScreenCTM() as DOMMatrix;

      const at = point as { x: number; y: number };

      return { x: at.x * matrix.a + at.y * matrix.c + matrix.e, y: at.x * matrix.b + at.y * matrix.d + matrix.f };
    },
    [selector, local] as [string, XY],
  );
}

async function clickAt(page: Page, selector: string, local: XY): Promise<void> {
  const point = await pointOf(page, selector, local);

  await page.mouse.click(point.x, point.y);
}

async function doubleClickAt(page: Page, selector: string, local: XY): Promise<void> {
  const point = await pointOf(page, selector, local);

  await page.mouse.dblclick(point.x, point.y);
}

/**
 * Centre of a mark of the overlay, in the window.
 */
async function markCenter(page: Page, testId: string): Promise<XY> {
  // marks are redrawn (replaced) after every change: wait for the one which stays
  let center: XY | null = null;

  await expect
    .poll(async () => {
      const box = await page.getByTestId(testId).boundingBox();

      center = box === null ? null : { x: box.x + box.width / 2, y: box.y + box.height / 2 };

      return center !== null;
    })
    .toBe(true);

  return center as unknown as XY;
}

/**
 * Centre of the box of an element of the drawing, in the window.
 */
async function pathCenter(page: Page, selector: string): Promise<XY> {
  return page.getByTestId("artwork").evaluate((host, css) => {
    const rect = ((host.shadowRoot as ShadowRoot).querySelector(css) as Element).getBoundingClientRect();

    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, selector);
}

/**
 * A point on the line of a path (part: 0 its start, 1 its end), in the window.
 */
async function markPoint(page: Page, selector: string, part: number): Promise<XY> {
  return page.getByTestId("artwork").evaluate(
    (host, [css, at]) => {
      const path = (host.shadowRoot as ShadowRoot).querySelector(css as string) as SVGPathElement;

      const point = path.getPointAtLength(path.getTotalLength() * (at as number));

      const matrix = path.getScreenCTM() as DOMMatrix;

      return { x: point.x * matrix.a + point.y * matrix.c + matrix.e, y: point.x * matrix.b + point.y * matrix.d + matrix.f };
    },
    [selector, part] as [string, number],
  );
}

/**
 * Types a drawing into the source pane and fits it into the canvas, the way a user starts to work on it:
 * objects are then big enough to be grabbed apart from the handles of their neighbours.
 */
async function openDrawing(page: Page, text: string): Promise<void> {
  await typeSource(page, text);

  await page.getByTestId("zoom-fit").click();

  await expect(page.getByTestId("canvas")).not.toHaveAttribute("data-zoom", "0.8");
}

async function inTree(page: Page, selector: string): Promise<number> {
  return page.getByTestId("artwork").evaluate((host, css) => (host.shadowRoot as ShadowRoot).querySelectorAll(css).length, selector);
}

test.describe("index.e2e.ts", () => {
  test("opens with the pencil icon in both panes, frame from width / height, fitted into the canvas", async ({ page }) => {
    await openPage(page, "/index.html");

    await expect(page.getByTestId("header-title")).toHaveText("SVG editor");

    expect(await sourceText(page)).toContain("M535.6 85.7c-21.9-21.9");

    expect(await inTree(page, "svg > svg > svg > path[fill='currentColor']")).toBe(1);

    await expect(page.getByTestId("frame-label")).toHaveText("640 × 640 · from width / height");

    await expect(page.getByTestId("frame")).toHaveAttribute("data-source", "size");

    // the overlay is redrawn (its marks replaced) after every change: wait for a frame which is there
    let frame = { x: 0, y: 0, width: 0, height: 0 };

    await expect
      .poll(async () => {
        const box = await page.getByTestId("frame").boundingBox();

        frame = box === null ? frame : box;

        return box !== null && box.width > 0;
      })
      .toBe(true);

    const canvas = (await page.getByTestId("canvas").boundingBox()) as { x: number; y: number; width: number; height: number };

    expect(frame.x).toBeGreaterThan(canvas.x);

    expect(frame.y + frame.height).toBeLessThan(canvas.y + canvas.height);

    expect(Math.abs(frame.width - frame.height)).toBeLessThanOrEqual(0.5);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");
  });

  test("text typed into the source pane is drawn on the canvas, untouched elements keep their identity", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL);

    expect(await inTree(page, "#box")).toBe(1);

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 24 24 · from viewBox");

    // remember the circle, then change only the rectangle in the text
    await page.getByTestId("artwork").evaluate((host) => {
      (window as unknown as { __dot: Element | null }).__dot = (host.shadowRoot as ShadowRoot).querySelector("#dot");
    });

    await typeSource(page, SMALL.replace('rx="3"', 'rx="8"'));

    expect(await inTree(page, "#box[rx='8']")).toBe(1);

    const same = await page.getByTestId("artwork").evaluate((host) => (host.shadowRoot as ShadowRoot).querySelector("#dot") === (window as unknown as { __dot: Element | null }).__dot);

    expect(same).toBe(true);

    // what was typed stays as typed
    expect(await sourceText(page)).toBe(SMALL.replace('rx="3"', 'rx="8"'));
  });

  test("broken text: drawing stays, Problems tab turns red, the line is marked in the gutter, jump goes there", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL);

    await typeSource(page, SMALL.replace('rx="3"/>', 'rx="3">'));

    // last good drawing is still there
    expect(await inTree(page, "#box[rx='3']")).toBe(1);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "error");

    await expect(page.getByTestId("tab-problems-count")).toHaveText("1");

    await expect(page.locator("#source .ace_gutter-cell.ace_error")).toHaveCount(1);

    await page.getByTestId("tab-problems").click();

    await expect(page.getByTestId("problems-entry-0")).toHaveAttribute("data-source", "xml");

    await page.getByTestId("problems-jump-0").click();

    const row = await page.evaluate(async () => {
      const element = document.getElementById("source") as HTMLElement & { ready: Promise<{ editor: { getCursorPosition: () => { row: number } } }> };

      const ready = await element.ready;

      return ready.editor.getCursorPosition().row;
    });

    expect(row).toBe(Number(((await page.getByTestId("problems-jump-0").textContent()) || "1:1").split(":")[0]) - 1);

    // fixed again: everything clears
    await typeSource(page, SMALL);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");

    await expect(page.locator("#source .ace_gutter-cell.ace_error")).toHaveCount(0);
  });

  test("hostile text is cleaned before it is drawn and reported as warnings", async ({ page }) => {
    const dialogs: string[] = [];

    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());

      await dialog.dismiss();
    });

    await openPage(page, "/index.html");

    await typeSource(page, SMALL.replace("</svg>", '<script>window.__pwned=true;alert(1)</script><path id="p" d="M0 0L5 5" onclick="alert(2)"/></svg>'));

    expect(await inTree(page, "script")).toBe(0);

    expect(await inTree(page, "#p")).toBe(1);

    expect(await inTree(page, "[onclick]")).toBe(0);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "warning");

    await expect(page.getByTestId("tab-problems-count")).toHaveText("2");

    expect(dialogs).toEqual([]);

    expect(await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned)).toBeUndefined();
  });

  test("view controls never change the source text, document controls do", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL);

    const before = await sourceText(page);

    const changes = await page.getByTestId("canvas").getAttribute("data-changes");

    await page.getByTestId("zoom-in").click();

    await page.getByTestId("zoom-in").click();

    await expect(page.getByTestId("zoom-value")).not.toHaveText("100%");

    await page.getByTestId("zoom-out").click();

    await page.getByTestId("zoom-fit").click();

    await page.getByTestId("view-outside").check();

    await page.getByTestId("view-background").selectOption("dark");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-background", "dark");

    await page.getByTestId("canvas").hover();

    await page.mouse.wheel(15, 25);

    expect(await sourceText(page)).toBe(before);

    expect(await page.getByTestId("canvas").getAttribute("data-changes")).toBe(changes);

    // a document control writes its attribute, and the source pane shows it
    await page.getByTestId("doc-viewbox").fill("0 0 48 24");

    await page.getByTestId("doc-viewbox").blur();

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 48 24 · from viewBox");

    expect(await sourceText(page)).toContain('viewBox="0 0 48 24"');
  });

  test("frame border follows the drawing through zoom and pan", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL.replace("<rect", '<rect id="marker" x="0" y="0" width="24" height="24" fill="none"/><rect'));

    async function compare(step: string): Promise<void> {
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

      // measured the same way as the marker: the geometry of the element, without its stroke
      const frame = await page.getByTestId("frame").evaluate((element) => {
        const rect = element.getBoundingClientRect();

        return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
      });

      const marker = await page.getByTestId("artwork").evaluate((host) => {
        const rect = ((host.shadowRoot as ShadowRoot).querySelector("#marker") as Element).getBoundingClientRect();

        return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
      });

      for (const key of ["x", "y", "width", "height"] as const) {
        expect(Math.abs(frame[key] - marker[key]), `${step}: ${key} ${frame[key]} vs ${marker[key]}`).toBeLessThanOrEqual(0.5);
      }
    }

    await compare("after load");

    await page.getByTestId("zoom-in").click();

    await compare("after zoom button");

    await page.getByTestId("canvas").hover();

    await page.mouse.wheel(40, -30);

    await compare("after pan");

    await page.keyboard.down("Control");

    await page.mouse.wheel(0, 80);

    await page.keyboard.up("Control");

    await compare("after zoom at cursor");

    await page.setViewportSize({ width: 1500, height: 800 });

    await compare("after window resize");
  });

  test("tabs of the side panel switch", async ({ page }) => {
    await openPage(page, "/index.html");

    await expect(page.getByTestId("panel-properties")).toBeVisible();

    await page.getByTestId("tab-shortcuts").click();

    await expect(page.getByTestId("panel-shortcuts")).toBeVisible();

    await expect(page.getByTestId("panel-properties")).toBeHidden();

    await page.getByTestId("tab-problems").click();

    await expect(page.getByTestId("problems-empty")).toBeVisible();
  });

  test("one undo for both panes: typing, a panel edit, undo and redo by buttons and by keys from either pane", async ({ page }) => {
    await openPage(page, "/index.html");

    const first = SMALL;

    const second = SMALL.replace('rx="3"', 'rx="8"');

    await typeSource(page, first);

    // a pause closes a burst of typing: the next typing is a step of its own
    await page.waitForTimeout(750);

    await typeSource(page, second);

    await page.getByTestId("doc-viewbox").fill("0 0 48 24");

    await page.getByTestId("doc-viewbox").blur();

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 48 24 · from viewBox");

    const third = await sourceText(page);

    expect(third).toContain('viewBox="0 0 48 24"');

    // 4 states: the icon, first, second, third
    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "3/4");

    // undo by button: the panel edit is gone
    await page.getByTestId("undo").click();

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 24 24 · from viewBox");

    expect(await inTree(page, "#box[rx='8']")).toBe(1);

    // undo by key with the focus in the source pane: ace uses the same history, not its own
    await page.locator("#source .ace_content").click();

    await page.keyboard.press("ControlOrMeta+Z");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "1/4");

    expect(await inTree(page, "#box[rx='3']")).toBe(1);

    expect(await sourceText(page)).toContain('rx="3"');

    // redo by key with the focus on the canvas
    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await page.keyboard.press("ControlOrMeta+Shift+Z");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "2/4");

    expect(await inTree(page, "#box[rx='8']")).toBe(1);

    await page.getByTestId("redo").click();

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 48 24 · from viewBox");

    expect(await sourceText(page)).toBe(third);

    await expect(page.getByTestId("redo")).toBeDisabled();

    // back to the very beginning: the icon
    for (let i = 0; i < 3; i += 1) {
      await page.getByTestId("undo").click();
    }

    await expect(page.getByTestId("undo")).toBeDisabled();

    expect(await sourceText(page)).toContain("M535.6 85.7c-21.9-21.9");

    // a new edit after undo drops what could be redone
    await page.getByTestId("doc-width").fill("100");

    await page.getByTestId("doc-width").blur();

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "1/2");

    await expect(page.getByTestId("redo")).toBeDisabled();
  });

  test("shortcuts: the tab lists what the editor has registered, ? opens it from the canvas only, fit by key", async ({ page }) => {
    await openPage(page, "/index.html");

    // nothing wrong with the shipped bindings
    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");

    await page.getByTestId("tab-shortcuts").click();

    for (const id of ["undo", "redo", "showShortcuts", "fitView", "zoomWheel"]) {
      await expect(page.getByTestId(`shortcut-row-${id}`)).toBeVisible();
    }

    await page.getByTestId("tab-properties").click();

    await expect(page.getByTestId("panel-shortcuts")).toBeHidden();

    // in the source ? is a character
    const applied = Number(await page.getByTestId("canvas").getAttribute("data-applied"));

    await page.locator("#source .ace_content").click();

    await page.keyboard.press("ControlOrMeta+End");

    await page.keyboard.press("Shift+Slash");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-applied", String(applied + 1));

    expect(await sourceText(page)).toMatch(/\?$/);

    await expect(page.getByTestId("panel-shortcuts")).toBeHidden();

    await expect(page.getByTestId("panel-shortcuts")).toHaveAttribute("data-focus", "ace");

    // on the canvas it opens the tab
    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await expect(page.getByTestId("canvas")).toBeFocused();

    await page.keyboard.press("Shift+Slash");

    await expect(page.getByTestId("panel-shortcuts")).toBeVisible();

    await expect(page.getByTestId("panel-shortcuts")).toHaveAttribute("data-focus", "canvas");

    await expect(page.getByTestId("shortcut-section-canvas")).toHaveAttribute("data-active", "true");

    // fit by key: zoom changes, then the key brings the fitted zoom back
    const fitted = await page.getByTestId("canvas").getAttribute("data-zoom");

    await page.getByTestId("zoom-in").click();

    await expect(page.getByTestId("canvas")).not.toHaveAttribute("data-zoom", fitted as string);

    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await page.keyboard.press("ControlOrMeta+Digit0");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-zoom", fitted as string);

    // the tooltip of the toolbar button shows the same keys
    const mac = await page.evaluate(() => /mac/i.test(navigator.platform));

    await page.getByTestId("zoom-fit").hover();

    await expect(page.getByTestId("tip-zoom-fit")).toBeVisible();

    await expect(page.getByTestId("tip-zoom-fit")).toContainText(mac ? "(⌘0)" : "(⌃0)");

    await expect(page.getByTestId("tip-zoom-fit")).toContainText("not part of the SVG");

    // in a field of the panel the same key is left alone
    await page.getByTestId("tab-properties").click();

    await page.getByTestId("zoom-in").click();

    const zoomed = await page.getByTestId("canvas").getAttribute("data-zoom");

    await page.getByTestId("doc-viewbox").click();

    await page.keyboard.press("ControlOrMeta+Digit0");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-zoom", zoomed as string);
  });

  test("files: open, drop and new document are each one step of history; download is the text of the source pane", async ({ page }) => {
    await openPage(page, "/index.html");

    const icon = await sourceText(page);

    // open through the picker
    const chooser = page.waitForEvent("filechooser");

    await page.getByTestId("file-open").click();

    const picked = await chooser;

    await picked.setFiles({ name: "small.svg", mimeType: "image/svg+xml", buffer: Buffer.from(SMALL) });

    await expect(page.locator("popover-toaster")).toContainText('"small.svg" opened');

    expect(await sourceText(page)).toBe(SMALL);

    expect(await inTree(page, "#box")).toBe(1);

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 24 24 · from viewBox");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "1/2");

    // download: the same text, default name (the root has no id and no title)
    const waiting = page.waitForEvent("download");

    await page.getByTestId("file-download").click();

    const download = await waiting;

    expect(download.suggestedFilename()).toBe("icon.svg");

    expect(fs.readFileSync(await download.path(), "utf8")).toBe(SMALL);

    // a file which is not an svg: said so, nothing changes, nothing lands in Problems
    await page.getByTestId("file-input").setInputFiles({ name: "notes.svg", mimeType: "image/svg+xml", buffer: Buffer.from("milk, bread") });

    await expect(page.locator("popover-toaster")).toContainText('"notes.svg" is not an SVG document');

    expect(await sourceText(page)).toBe(SMALL);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "1/2");

    // new document: there is a drawing, so it asks first
    await page.getByTestId("file-new").click();

    await page.getByTestId("file-preset-48").click();

    await page.getByTestId("file-create").click();

    await page.getByTestId("file-confirm-yes").click();

    await expect(page.getByTestId("frame-label")).toHaveText("0 0 48 48 · from viewBox");

    expect(await sourceText(page)).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"/>');

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "2/3");

    // undo twice: the opened file, then the icon the page started with, each as the identical text
    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(SMALL);

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(icon);

    await expect(page.getByTestId("undo")).toBeDisabled();
  });

  test("files: a hostile file dropped on the page is cleaned and reported; copy link gives a link with the document", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    await openPage(page, "/index.html");

    const hostile = SMALL.replace("</svg>", '<script>alert(1)</script><rect id="extra" width="2" height="2" onclick="alert(2)"/></svg>');

    const transfer = await page.evaluateHandle((content) => {
      const data = new DataTransfer();

      data.items.add(new File([content], "gift.svg", { type: "image/svg+xml" }));

      return data;
    }, hostile);

    await page.dispatchEvent("body", "dragover", { dataTransfer: transfer });

    await expect(page.locator("body")).toHaveAttribute("data-dropping", "true");

    await page.dispatchEvent("body", "drop", { dataTransfer: transfer });

    await expect(page.locator("body")).not.toHaveAttribute("data-dropping", "true");

    expect(await inTree(page, "#extra")).toBe(1);

    expect(await inTree(page, "script")).toBe(0);

    expect(await sourceText(page)).not.toContain("alert");

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "warning");

    await page.getByTestId("file-copy-svg").click();

    await expect(page.locator("popover-toaster")).toContainText("SVG copied");

    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await sourceText(page));

    // copy link right after the change: the link is not stale
    await page.getByTestId("file-copy-link").click();

    const link = await page.evaluate(() => navigator.clipboard.readText());

    expect(link).toBe(page.url());

    const other = await context.newPage();

    await openPage(other, link);

    const extra = await other.getByTestId("artwork").evaluate((host) => (host.shadowRoot as ShadowRoot).querySelectorAll("#extra").length);

    expect(extra).toBe(1);

    await other.close();
  });

  test("node tool: click a path to edit it, drag an anchor, one step of history, undo gives the identical text", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, TWO);

    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await page.keyboard.press("KeyA");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "node");

    // two paths: nothing is guessed
    await expect(page.getByTestId("node-status")).toHaveText("Click a path on the canvas to edit its anchors.");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-anchors", "0");

    const tri = await pathCenter(page, "#tri");

    await page.mouse.click(tri.x, tri.y);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-editing", "tri");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-anchors", "3");

    await expect(page.getByTestId("node-status")).toHaveText("3 anchors · selected: 0");

    await expect(page.getByTestId("node-delete")).toBeDisabled();

    const history = await page.getByTestId("canvas").getAttribute("data-history");

    // drag the second anchor
    const from = await markCenter(page, "node-anchor-0-1");

    await page.mouse.move(from.x, from.y);

    await page.mouse.down();

    await page.mouse.move(from.x + 15, from.y + 10, { steps: 4 });

    await page.mouse.move(from.x + 30, from.y + 20, { steps: 4 });

    await page.mouse.up();

    const after = await markCenter(page, "node-anchor-0-1");

    expect(Math.hypot(after.x - (from.x + 30), after.y - (from.y + 20))).toBeLessThanOrEqual(1);

    // the text follows, only the moved point was rewritten
    const edited = await sourceText(page);

    expect(edited).not.toBe(TWO);

    expect(edited).toContain('id="wave" d="M10 40 C10 20 30 20 40 40 S70 60 70 40"');

    expect(edited).toMatch(/id="tri" d="M70 10 L[\d.]+ [\d.]+ L80 25 Z"/);

    const [position, size] = (history as string).split("/").map(Number);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", `${position + 1}/${size + 1}`);

    await expect(page.getByTestId("node-status")).toHaveText("3 anchors · selected: 1 · type: corner");

    // undo by key on the canvas: identical text, marks back on the path
    await page.keyboard.press("ControlOrMeta+Z");

    expect(await sourceText(page)).toBe(TWO);

    const back = await markCenter(page, "node-anchor-0-1");

    expect(Math.hypot(back.x - from.x, back.y - from.y)).toBeLessThanOrEqual(1);

    await page.keyboard.press("ControlOrMeta+Shift+Z");

    expect(await sourceText(page)).toBe(edited);
  });

  test("node tool: node type by key and by button, delete, select all, step back with Esc", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, TWO);

    await page.getByTestId("tool-node").click();

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "node");

    await expect(page.getByTestId("group-node")).toBeVisible();

    // the wave is only a stroke: pressed on its line
    const start = await markPoint(page, "#wave", 0.3);

    await page.mouse.click(start.x, start.y);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-editing", "wave");

    await expect(page.getByTestId("node-anchor-0-1")).toHaveAttribute("data-shape", "diamond");

    const middle = await markCenter(page, "node-anchor-0-1");

    await page.mouse.click(middle.x, middle.y);

    await expect(page.getByTestId("node-status")).toHaveText("3 anchors · selected: 1 · type: symmetric");

    await page.keyboard.press("Digit3");

    await expect(page.getByTestId("node-anchor-0-1")).toHaveAttribute("data-shape", "square");

    await expect(page.getByTestId("node-status")).toHaveText("3 anchors · selected: 1 · type: corner");

    await page.getByTestId("node-smooth").click();

    await expect(page.getByTestId("node-anchor-0-1")).toHaveAttribute("data-shape", "circle");

    // select all by key, then Esc clears the selection, the path stays edited
    await page.getByTestId("canvas").focus();

    await page.keyboard.press("ControlOrMeta+A");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selected", "3");

    await page.keyboard.press("Escape");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selected", "0");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-editing", "wave");

    // delete an anchor by key
    const first = await markCenter(page, "node-anchor-0-1");

    await page.mouse.click(first.x, first.y);

    await page.keyboard.press("Backspace");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-anchors", "2");

    expect(await sourceText(page)).not.toContain("S70 60 70 40");

    // Esc: leaves the path, then the tool
    await page.keyboard.press("Escape");

    await expect(page.getByTestId("canvas")).not.toHaveAttribute("data-editing");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-anchors", "0");

    await page.keyboard.press("Escape");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "select");

    await expect(page.getByTestId("group-node")).toBeHidden();
  });

  test("node tool: the only path is edited at once; marks follow the text; a path removed from the text is left", async ({ page }) => {
    await openPage(page, "/index.html");

    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await page.keyboard.press("KeyA");

    // the pencil icon is one path
    await expect(page.getByTestId("canvas")).toHaveAttribute("data-editing", "path");

    await expect(page.locator('[data-testid^="node-anchor-"]').first()).toBeVisible();

    // the Shortcuts tab now has the node tool on top
    await page.getByTestId("tab-shortcuts").click();

    await expect(page.locator('[data-testid^="shortcut-section-"]').first()).toHaveAttribute("data-context", "node");

    await typeSource(page, ONE);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-editing", "only");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-anchors", "3");

    await typeSource(page, ONE.replace("L80 25 Z", "L80 25 L60 25 Z"));

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-anchors", "4");

    // path data which cannot be read: said in Problems, the path is left
    await typeSource(page, ONE.replace("L80 25 Z", "L80 Z"));

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "warning");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-anchors", "0");

    await typeSource(page, ONE.replace("<path", "<rect").replace(' d="M70 10 L90 10 L80 25 Z"', ' width="5" height="5"'));

    await expect(page.getByTestId("canvas")).not.toHaveAttribute("data-editing");
  });

  test("select tool: click, shift + click, group by key, undo gives the identical text and drops the selection", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await expect(page.getByTestId("selection-status")).toContainText("Nothing selected");

    await expect(page.getByTestId("sel-group")).toBeDisabled();

    await clickAt(page, "#a", { x: 8, y: 8 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "a");

    await expect(page.getByTestId("selection-outline-0")).toHaveAttribute("data-id", "a");

    await expect(page.getByTestId("selection-status")).toHaveText("a");

    await page.keyboard.down("Shift");

    await clickAt(page, "#b", { x: 45, y: 45 });

    await page.keyboard.up("Shift");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "a b");

    // selecting is not a change of the document
    expect(await sourceText(page)).toBe(THREE);

    const history = await page.getByTestId("canvas").getAttribute("data-history");

    await page.keyboard.press("ControlOrMeta+G");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "<g>");

    expect(await sourceText(page)).toContain('<g><rect id="a"');

    const [position, size] = (history as string).split("/").map(Number);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", `${position + 1}/${size + 1}`);

    await page.keyboard.press("ControlOrMeta+Z");

    expect(await sourceText(page)).toBe(THREE);

    // the group is gone: so is its outline
    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "");

    await expect(page.getByTestId("selection-outline-0")).toHaveCount(0);
  });

  test("select tool: drawing order and delete by keys, select all, Esc", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await clickAt(page, "#a", { x: 8, y: 8 });

    await page.keyboard.press("ControlOrMeta+BracketRight");

    expect(await sourceText(page)).toMatch(/id="b"[\s\S]*id="a"[\s\S]*id="grp"/);

    await page.keyboard.press("ControlOrMeta+BracketLeft");

    expect(await sourceText(page)).toBe(THREE);

    // already at the bottom: said, nothing changes
    await page.keyboard.press("ControlOrMeta+BracketLeft");

    await expect(page.locator("popover-toaster")).toContainText("Not done: already there");

    expect(await sourceText(page)).toBe(THREE);

    await page.keyboard.press("ControlOrMeta+A");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "a b grp");

    await page.keyboard.press("Escape");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "");

    await clickAt(page, "#b", { x: 45, y: 45 });

    await page.keyboard.press("Backspace");

    expect(await sourceText(page)).not.toContain('id="b"');

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "");

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(THREE);
  });

  test("one-way actions: marked, say what is lost, offer undo; undo gives the identical text, redo the result", async ({ page }) => {
    await openPage(page, "/index.html");

    // how to get each one-way action of the editor ready to run. A new one without an entry here fails the test
    const prepare: Record<string, () => Promise<void>> = {
      "sel-ungroup": async () => {
        await openDrawing(page, THREE);

        await clickAt(page, "#c", { x: 0, y: -6 });

        await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "grp");
      },
      "sel-to-path": async () => {
        await openDrawing(page, THREE);

        await clickAt(page, "#a", { x: 8, y: 8 });

        await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "a");
      },
    };

    prepare["sel-simplify"] = async () => {
      await openDrawing(page, SEALED);

      await clickAt(page, "#word", { x: 7, y: 17 });

      await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "word");
    };

    for (const id of ["path-flatten", "path-thin"]) {
      prepare[id] = async () => {
        await openDrawing(page, CURVED);

        await clickAt(page, "#wave", { x: 20, y: 30 });

        await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "wave");
      };
    }

    for (const operation of ["union", "intersection", "difference", "exclusion"]) {
      prepare[`bool-${operation}`] = async () => {
        await openDrawing(page, THREE);

        await clickAt(page, "#a", { x: 8, y: 8 });

        await page.keyboard.down("Shift");

        await clickAt(page, "#b", { x: 45, y: 45 });

        await page.keyboard.up("Shift");

        await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "a b");
      };
    }

    prepare["sel-release"] = async () => {
      await openDrawing(page, CLIPPED);

      // inside of the circle it is clipped by: the rest of it is not there to be clicked
      await clickAt(page, "#pic", { x: 30, y: 30 });

      await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "pic");
    };

    prepare["sel-apply"] = async () => {
      await openDrawing(page, MOVED);

      await clickAt(page, "#m", { x: 20, y: 15 });

      await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "m");
    };

    // what the result of each has to contain
    const result: Record<string, string> = {
      "sel-apply": '<path id="m" d="M15 15 L35 15 L25 30 Z" fill="teal"/>',
      "sel-simplify": '<text id="word" x="5" y="20" font-size="8">Hello</text>',
      "path-flatten": '<path id="wave" d="M10 30 L',
      "path-thin": '<path id="wave" d="M10 30 L',
      // "a" is 5..35, "b" is 20..50: the bottom one gives its id and paint, the other is gone
      "bool-union": '<path id="a" d="M5 5 L35 5 L35 20 L50 20 L50 50 L20 50 L20 35 L5 35 Z" fill="steelblue"/>\n  \n  <g',
      "bool-intersection": '<path id="a" d="M20 20 L35 20 L35 35 L20 35 Z" fill="steelblue"/>',
      "bool-difference": '<path id="a" d="M5 5 L35 5 L35 20 L20 20 L20 35 L5 35 Z" fill="steelblue"/>',
      "bool-exclusion": 'Z M',
      "sel-release": '<rect id="pic" x="10" y="10" width="40" height="40" fill="teal"/><circle id="hole" cx="30" cy="30" r="12"/>',
      "sel-ungroup": '<circle id="c" r="10" transform="translate(70,30)" fill="teal"/>',
      "sel-to-path": '<path id="a" d="M5 5 H35 V35 H5 Z" fill="steelblue"/>',
    };

    const ids = await page.locator('[data-oneway="true"]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute("data-action") as string));

    expect(ids.length).toBeGreaterThan(0);

    for (const id of ids) {
      expect(prepare[id], `one-way action ${id} needs a fixture in this test`).toBeDefined();

      await prepare[id]();

      const before = await sourceText(page);

      const button = page.getByTestId(id);

      await expect(page.getByTestId(`${id}-oneway`)).toBeVisible();

      await button.hover();

      await expect(page.getByTestId(`tip-${id}`)).toContainText("Lost: ");

      await expect(page.getByTestId(`tip-${id}`)).toContainText("not after a reload");

      await button.click();

      await expect.poll(() => sourceText(page)).not.toBe(before);

      const after = await sourceText(page);

      // the message offers the way back
      const toast = page.locator("popover-toaster .toast").last();

      await toast.getByRole("button", { name: "Undo" }).click();

      await expect.poll(() => sourceText(page)).toBe(before);

      await page.getByTestId("redo").click();

      expect(await sourceText(page)).toBe(after);

      expect(after).toContain(result[id]);
    }
  });

  test("select tool: double click goes inside of a group, on a path it opens the node tool for that path", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await clickAt(page, "#c", { x: 0, y: -6 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "grp");

    await page.waitForTimeout(400);

    await doubleClickAt(page, "#c", { x: 0, y: -6 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "c");

    await expect(page.getByTestId("selection-status")).toHaveText("c · inside of grp");

    await expect(page.getByTestId("selection-level")).toHaveCount(1);

    // Esc: the selection, then the group
    await page.keyboard.press("Escape");

    await expect(page.getByTestId("selection-status")).toContainText("Nothing selected · inside of grp");

    await page.keyboard.press("Escape");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "grp");

    await expect(page.getByTestId("selection-level")).toHaveCount(0);

    // a path inside of the group: in, then its anchors
    await page.waitForTimeout(400);

    await doubleClickAt(page, "#p", { x: 0, y: 5 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "p");

    await page.waitForTimeout(400);

    await doubleClickAt(page, "#p", { x: 0, y: 5 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "node");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-editing", "p");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-anchors", "2");

    // with the node tool a press on the canvas is not a selection of objects
    await clickAt(page, "#a", { x: 8, y: 8 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "p");
  });

  test("layers: rows follow the document, selection goes both ways, reorder and rename are steps, hide is not", async ({ page }) => {
    await openPage(page, "/index.html");

    // the icon the page opens with: one path without an id
    await expect(page.getByTestId("layers-row-0")).toHaveAttribute("data-tag", "path");

    await openDrawing(page, THREE);

    const labels = (): Promise<string[]> =>
      page
        .getByTestId("layers-rows")
        .locator(".tree-row")
        .evaluateAll((items) => items.map((item) => (item.querySelector(".tree-label") as Element).textContent || ""));

    // top row = drawn on top
    expect(await labels()).toEqual(["grp", "p", "c", "b", "a"]);

    // row -> canvas, also for something inside of a group
    await page.getByTestId("layers-row-c").click();

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "c");

    await expect(page.getByTestId("selection-status")).toHaveText("c · inside of grp");

    await expect(page.getByTestId("selection-outline-0")).toHaveAttribute("data-id", "c");

    // canvas -> row
    await clickAt(page, "#a", { x: 8, y: 8 });

    await expect(page.getByTestId("layers-row-a")).toHaveAttribute("data-selected", "true");

    await expect(page.getByTestId("layers-row-c")).toHaveAttribute("data-selected", "false");

    // hide: nothing in the text, nothing in history
    const history = await page.getByTestId("canvas").getAttribute("data-history");

    await page.getByTestId("layers-eye-b").click();

    await expect(page.getByTestId("layers-row-b")).toHaveAttribute("data-hidden", "true");

    const hiddenNow = await page.getByTestId("artwork").evaluate((host) => getComputedStyle((host.shadowRoot as ShadowRoot).querySelector("#b") as Element).display);

    expect(hiddenNow).toBe("none");

    expect(await sourceText(page)).toBe(THREE);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", history as string);

    await page.getByTestId("layers-eye-b").click();

    // drag "a" above "b": drawn over it, one step, undo gives the identical text
    const target = page.getByTestId("layers-row-b");

    await page.getByTestId("layers-row-a").dragTo(target, { targetPosition: { x: 60, y: 3 } });

    expect(await labels()).toEqual(["grp", "p", "c", "a", "b"]);

    expect(await sourceText(page)).toMatch(/id="b"[\s\S]*id="a"[\s\S]*id="grp"/);

    const [position, size] = (history as string).split("/").map(Number);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", `${position + 1}/${size + 1}`);

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(THREE);

    expect(await labels()).toEqual(["grp", "p", "c", "b", "a"]);

    // rename: the text follows
    await page.getByTestId("layers-label-grp").dblclick();

    await page.getByTestId("layers-rename").fill("badge");

    await page.getByTestId("layers-rename").press("Enter");

    await expect(page.getByTestId("layers-row-badge")).toBeVisible();

    expect(await sourceText(page)).toContain('<g id="badge" transform="translate(70,30)" fill="teal">');

    // with the node tool at work, picking a row goes back to whole objects
    await page.getByTestId("tool-node").click();

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "node");

    await page.getByTestId("layers-row-b").click();

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "select");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "b");
  });

  test("pen tool: a drawn path is one step with the paint of a new object; undo while drawing takes an anchor back", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await page.keyboard.press("KeyP");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "draw");

    await expect(page.getByTestId("group-pen")).toBeVisible();

    const history = await page.getByTestId("canvas").getAttribute("data-history");

    await clickAt(page, "#a", { x: 60, y: 5 });

    await clickAt(page, "#a", { x: 90, y: 5 });

    await clickAt(page, "#a", { x: 90, y: 20 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-pen", "3");

    // not in history yet: undo is "one anchor back"
    await page.keyboard.press("ControlOrMeta+Z");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-pen", "2");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", history as string);

    await clickAt(page, "#a", { x: 75, y: 25 });

    // the first anchor closes
    await clickAt(page, "#a", { x: 60, y: 5 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-pen", "0");

    const drawn = await sourceText(page);

    expect(drawn).toContain('<path fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" d="M60 5 L90 5 L75 25 Z"/></svg>');

    const [position, size] = (history as string).split("/").map(Number);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", `${position + 1}/${size + 1}`);

    // the new path has a row in Layers and is what is selected
    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "<path>");

    await page.keyboard.press("ControlOrMeta+Z");

    expect(await sourceText(page)).toBe(THREE);
  });

  test("pen tool: draws into the entered group in its coordinates; Esc throws away, then leaves the tool; switching keeps", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    // go inside of the group, then draw
    await doubleClickAt(page, "#c", { x: 0, y: -6 });

    await expect(page.getByTestId("selection-status")).toHaveText("c · inside of grp");

    await page.getByTestId("tool-pen").click();

    await clickAt(page, "#a", { x: 60, y: 50 });

    await clickAt(page, "#a", { x: 90, y: 55 });

    await page.getByTestId("canvas").focus();

    await page.keyboard.press("Enter");

    // the group is moved by (70,30): the path is written in the units of the group
    expect(await sourceText(page)).toContain('d="M-10 20 L20 25"/></g>');

    // Esc: the path being drawn is gone, nothing was added
    const before = await sourceText(page);

    await clickAt(page, "#a", { x: 60, y: 10 });

    await clickAt(page, "#a", { x: 90, y: 10 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-pen", "2");

    await page.keyboard.press("Escape");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-pen", "0");

    expect(await sourceText(page)).toBe(before);

    await page.keyboard.press("Escape");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "select");

    // switching the tool in the middle keeps the path
    await page.keyboard.press("KeyP");

    await clickAt(page, "#a", { x: 60, y: 10 });

    await clickAt(page, "#a", { x: 90, y: 10 });

    await page.keyboard.press("KeyV");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "select");

    expect(await sourceText(page)).toContain('d="M-10 -20 L20 -20"');
  });

  test("shape tools: a rect drawn by key and drag is selected, its fields edit it, a wrong value is refused", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await page.keyboard.press("KeyR");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-draw", "rect");

    const from = await pointOf(page, "#a", { x: 60, y: 40 });

    const to = await pointOf(page, "#a", { x: 90, y: 55 });

    await page.mouse.move(from.x, from.y);

    await page.mouse.down();

    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });

    await page.mouse.move(to.x, to.y, { steps: 3 });

    await page.mouse.up();

    const drawn = '<rect fill="none" stroke="currentColor" stroke-width="1" x="60" y="40" width="30" height="15"/></svg>';

    expect(await sourceText(page)).toContain(drawn);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "<rect>");

    // back to whole objects: the new rect is selected and has its numbers as fields
    await page.keyboard.press("KeyV");

    await expect(page.getByTestId("shape-fields")).toBeVisible();

    await expect(page.getByTestId("shape-width")).toHaveValue("30");

    await page.getByTestId("shape-width").fill("40");

    await page.getByTestId("shape-width").blur();

    expect(await sourceText(page)).toContain('x="60" y="40" width="40" height="15"/></svg>');

    await page.getByTestId("shape-rx").fill("3");

    await page.getByTestId("shape-rx").blur();

    expect(await sourceText(page)).toContain('width="40" height="15" rx="3"/></svg>');

    // refused: said at the field, the document keeps the old value
    await page.getByTestId("shape-height").fill("-5");

    await page.getByTestId("shape-height").blur();

    await expect(page.getByTestId("shape-fields")).toContainText("height cannot be negative");

    expect(await sourceText(page)).toContain('height="15" rx="3"/></svg>');

    // undo: the two edits, then the rect itself
    await page.getByTestId("undo").click();

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toContain(drawn);

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(THREE);

    // a path has no such fields; an ellipse and a line can be drawn too
    await expect(page.getByTestId("shape-fields")).toBeHidden();

    await page.getByTestId("tool-ellipse").click();

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-draw", "ellipse");

    await page.getByTestId("canvas").focus();

    await page.keyboard.press("KeyL");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-draw", "line");

    await page.keyboard.press("Escape");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-tool", "select");
  });

  test("transform: drag moves, arrows nudge, a handle scales; each is one step and undo gives the identical text", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    const at = async (selector: string): Promise<{ left: number; top: number; width: number }> =>
      page.getByTestId("artwork").evaluate((host, css) => {
        const rect = ((host.shadowRoot as ShadowRoot).querySelector(css) as Element).getBoundingClientRect();

        return { left: rect.left, top: rect.top, width: rect.width };
      }, selector);

    const before = await at("#a");

    const grab = await pointOf(page, "#a", { x: 10, y: 10 });

    // one unit of the drawing in pixels
    const unit = before.width / 30;

    // drag by 10 units to the right and 5 down
    await page.mouse.move(grab.x, grab.y);

    await page.mouse.down();

    await page.mouse.move(grab.x + 5 * unit, grab.y + 2 * unit, { steps: 3 });

    await page.mouse.move(grab.x + 10 * unit, grab.y + 5 * unit, { steps: 3 });

    await page.mouse.up();

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "a");

    const moved = await at("#a");

    expect(Math.abs(moved.left - (before.left + 10 * unit))).toBeLessThanOrEqual(0.5);

    expect(Math.abs(moved.top - (before.top + 5 * unit))).toBeLessThanOrEqual(0.5);

    expect(await sourceText(page)).toMatch(/<rect id="a" x="5" y="5" width="30" height="30" fill="steelblue" transform="translate\(10(\.\d+)?,5(\.\d+)?\)"\/>/);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "2/3");

    // arrows: with the select tool they move the selection
    await page.keyboard.press("ControlOrMeta+Z");

    expect(await sourceText(page)).toBe(THREE);

    await clickAt(page, "#a", { x: 10, y: 10 });

    await page.keyboard.press("ArrowRight");

    await page.keyboard.press("Shift+ArrowDown");

    expect(await sourceText(page)).toContain('fill="steelblue" transform="translate(1,10)"/>');

    await page.keyboard.press("ControlOrMeta+Z");

    await page.keyboard.press("ControlOrMeta+Z");

    expect(await sourceText(page)).toBe(THREE);

    // a handle of the box: twice as big, the opposite corner stays
    await clickAt(page, "#a", { x: 10, y: 10 });

    const handle = await page.getByTestId("box-handle-se").boundingBox();

    if (handle === null) {
      throw new Error("the box has no handle");
    }

    const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };

    await page.mouse.move(from.x, from.y);

    await page.mouse.down();

    await page.mouse.move(from.x + 15 * unit, from.y + 15 * unit, { steps: 3 });

    await page.mouse.move(from.x + 30 * unit, from.y + 30 * unit, { steps: 3 });

    await page.mouse.up();

    const scaled = await at("#a");

    expect(Math.abs(scaled.left - before.left)).toBeLessThanOrEqual(0.5);

    expect(Math.abs(scaled.width - before.width * 2)).toBeLessThanOrEqual(1);

    expect(await sourceText(page)).toMatch(/fill="steelblue" transform="translate\(-5(\.\d+)?,-5(\.\d+)?\) scale\(2(\.0\d*)?\)"\/>/);

    // flip from the panel is a step too
    await page.getByTestId("sel-flip-h").click();

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "3/4");

    await page.getByTestId("undo").click();

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(THREE);

    // the node tool has no box
    await page.getByTestId("tool-node").click();

    await expect(page.getByTestId("box-handle-se")).toHaveCount(0);
  });

  test("opaque: an element without a tool is a sealed box with a note; it moves by its transform only; animations stand still", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, SEALED);

    await clickAt(page, "#word", { x: 7, y: 17 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "word");

    await expect(page.getByTestId("selection-outline-0")).toHaveAttribute("data-sealed", "true");

    await expect(page.getByTestId("selection-note")).toContainText("No editing tools for <text>");

    // shape tools of the panel are not offered for it
    await expect(page.getByTestId("shape-fields")).toBeHidden();

    await expect(page.getByTestId("sel-to-path")).toBeDisabled();

    await page.keyboard.press("ArrowRight");

    expect(await sourceText(page)).toBe(SEALED.replace('font-size="8">', 'font-size="8" transform="translate(1,0)">'));

    // Layers: the badge and the chip
    await expect(page.getByTestId("layers-opaque-word")).toHaveCount(1);

    await page.getByTestId("layers-chip-text").click();

    await expect(page.getByTestId("layers-select-shown")).toHaveText("select all shown (1)");

    await page.getByTestId("layers-chip-opaque").click();

    await expect(page.getByTestId("layers-select-shown")).toHaveText("select all shown (0)");

    await page.getByTestId("layers-chip-all").click();

    // a known element: plain box, no note
    await clickAt(page, "#beat", { x: 55, y: 15 });

    await expect(page.getByTestId("selection-outline-0")).toHaveAttribute("data-sealed", "false");

    await expect(page.getByTestId("selection-note")).toBeHidden();

    // its animation does not run on the canvas
    const left = (): Promise<number> => page.getByTestId("artwork").evaluate((host) => ((host.shadowRoot as ShadowRoot).querySelector("#beat") as Element).getBoundingClientRect().left);

    const first = await left();

    await page.waitForTimeout(300);

    expect(await left()).toBe(first);

    expect(await sourceText(page)).toContain("<animate ");
  });

  test("clipboard: copy and paste add a piece, duplicate by key, a whole pasted document replaces the drawing", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await clickAt(page, "#a", { x: 8, y: 8 });

    await page.keyboard.press("ControlOrMeta+C");

    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('<svg xmlns="http://www.w3.org/2000/svg" data-svg-editor-fragment="1"><rect id="a" x="5" y="5" width="30" height="30" fill="steelblue"/></svg>');

    await page.keyboard.press("ControlOrMeta+V");

    // added, not replaced: one step, selected, with an id of its own
    expect(await sourceText(page)).toBe(THREE.replace("</svg>", '<rect id="a-2" x="5" y="5" width="30" height="30" fill="steelblue" transform="translate(10,10)"/></svg>'));

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "a-2");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "2/3");

    await page.keyboard.press("ControlOrMeta+Z");

    expect(await sourceText(page)).toBe(THREE);

    // duplicate by key: right above its original
    await clickAt(page, "#b", { x: 45, y: 45 });

    await page.keyboard.press("ControlOrMeta+D");

    expect(await sourceText(page)).toContain('fill="tomato"/><rect id="b-2" x="20" y="20" width="30" height="30" fill="tomato" transform="translate(10,10)"/>');

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "b-2");

    // cut
    await page.keyboard.press("ControlOrMeta+X");

    expect(await sourceText(page)).toBe(THREE);

    // typing in the source: copy and paste are the editor's own
    await page.locator("#source .ace_content").click();

    await page.keyboard.press("ControlOrMeta+A");

    await page.keyboard.press("ControlOrMeta+C");

    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(THREE);

    // a whole document on the canvas: a new drawing, one step back to the old one
    await page.evaluate((content) => navigator.clipboard.writeText(content), SMALL);

    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await page.keyboard.press("ControlOrMeta+V");

    await expect(page.locator("popover-toaster")).toContainText("Pasted SVG opened");

    expect(await sourceText(page)).toBe(SMALL);

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(THREE);
  });

  test("paint: the panel shows the paint of the selection with its source; a change is one step on that shape only", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await expect(page.getByTestId("paint-empty")).toHaveText("Select a shape to see how it is painted.");

    await clickAt(page, "#a", { x: 8, y: 8 });

    await expect(page.locator('[data-testid^="paint-fill-swatch-"][aria-pressed="true"]')).toHaveAttribute("data-text", "steelblue");

    await expect(page.getByTestId("paint-source-fill")).toHaveText("own");

    await expect(page.getByTestId("paint-source-stroke")).toHaveText("default");

    // a colour the drawing already uses, in its notation
    await page.locator('[data-testid^="paint-stroke-swatch-"][data-text="tomato"]').click();

    await page.getByTestId("paint-width-2").click();

    expect(await sourceText(page)).toBe(THREE.replace('fill="steelblue"/>', 'fill="steelblue" stroke="tomato" stroke-width="2"/>'));

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "3/4");

    // the circle inside of the group: its fill is the group's
    await page.getByTestId("layers-row-c").click();

    await expect(page.getByTestId("paint-source-fill")).toHaveText("inherited from <g#grp>");

    await page.locator('[data-testid^="paint-fill-swatch-"][data-text="none"]').click();

    expect(await sourceText(page)).toContain('<g id="grp" transform="translate(70,30)" fill="teal">\n    <circle id="c" r="10" fill="none"/>');

    await page.getByTestId("undo").click();

    await page.getByTestId("undo").click();

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(THREE);

    // with another tool the panel is not offered
    await page.getByTestId("tool-pen").click();

    await expect(page.getByTestId("group-paint")).toBeHidden();
  });

  test("paint: the fill of a shape becomes a gradient and a colour again; each change is a step, undo gives the identical text", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await expect(page.getByTestId("group-gradient")).toBeHidden();

    await clickAt(page, "#b", { x: 45, y: 45 });

    await expect(page.getByTestId("group-gradient")).toBeVisible();

    await page.getByTestId("gradient-kind-linear").click();

    // from the colour the shape had, in the notation of the file, to white
    const made = await sourceText(page);

    expect(made).toContain('<defs><linearGradient id="linear"><stop offset="0" stop-color="tomato"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs>');

    expect(made).toContain('<rect id="b" x="20" y="20" width="30" height="30" fill="url(#linear)"/>');

    // the picker of the panel knows the fill is a reference now
    await expect(page.locator('[data-testid^="paint-fill-swatch-"][aria-pressed="true"]')).toHaveAttribute("data-text", "url(#linear)");

    // the gradient is listed under Definitions of Layers
    await page.getByTestId("layers-definitions").locator("summary").click();

    await expect(page.getByTestId("layers-row-linear")).toBeVisible();

    await page.getByTestId("gradient-color-0").fill("teal");

    await page.getByTestId("gradient-color-0").blur();

    expect(await sourceText(page)).toContain('<stop offset="0" stop-color="teal"/>');

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(made);

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(THREE);

    await page.getByTestId("redo").click();

    await page.getByTestId("gradient-kind-solid").click();

    // the first stop is the colour again; the gradient is gone with its <defs>: the file it started as
    expect(await sourceText(page)).toBe(THREE);
  });

  test("effect: a drop shadow on the selected shape is one step per change; none removes its filter; undo gives the identical text", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await expect(page.getByTestId("group-effect")).toBeHidden();

    await clickAt(page, "#a", { x: 8, y: 8 });

    await expect(page.getByTestId("effect")).toHaveAttribute("data-effect", "none");

    await page.getByTestId("effect-preset-shadow").click();

    const made = await sourceText(page);

    // the region is the box of the square (5..35) with room for the blur and the offset
    expect(made).toContain('<defs><filter id="shadow" filterUnits="userSpaceOnUse" x="2.5" y="2.5" width="35.5" height="35.5"><feDropShadow dx="0.5" dy="0.5" stdDeviation="0.5" flood-color="#000000" flood-opacity="0.4"/></filter></defs>');

    expect(made).toContain('<rect id="a" x="5" y="5" width="30" height="30" fill="steelblue" filter="url(#shadow)"/>');

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "2/3");

    // a slider released is one more step
    await page.getByTestId("effect-blur").evaluate((element) => {
      const input = element as HTMLInputElement;

      input.value = "2";

      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(await sourceText(page)).toContain('stdDeviation="2"');

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "3/4");

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(made);

    await page.getByTestId("effect-preset-none").click();

    expect(await sourceText(page)).toBe(THREE);

    // a sealed element can have an effect too: it is set from the outside
    await page.getByTestId("layers-row-grp").click();

    await page.getByTestId("effect-preset-blur").click();

    expect(await sourceText(page)).toContain('<g id="grp" transform="translate(70,30)" fill="teal" filter="url(#blur)">');
  });

  test("paint: currentColor is previewed on the canvas with the colour of the config and stays a keyword", async ({ page }) => {
    await openPage(page, "/index.html");

    // the icon the page opens with is painted with currentColor
    const fill = await page.getByTestId("artwork").evaluate((host) => getComputedStyle((host.shadowRoot as ShadowRoot).querySelector("path") as Element).fill);

    expect(fill).toBe("rgb(31, 31, 31)");

    expect(await sourceText(page)).toContain('fill="currentColor"');

    await page.getByTestId("canvas").click();

    await expect(page.locator('[data-testid^="paint-fill-swatch-"][aria-pressed="true"]')).toHaveAttribute("data-text", "currentColor");
  });

  test("text tool: click and type a text, one step; double click a text to change it; the font panel writes onto it", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });

    await page.keyboard.press("KeyT");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-draw", "text");

    await expect(page.getByTestId("group-text")).toBeVisible();

    const history = await page.getByTestId("canvas").getAttribute("data-history");

    await clickAt(page, "#a", { x: 60, y: 50 });

    await expect(page.getByTestId("text-input")).toBeFocused();

    // keys go to the text: T, V and Backspace are characters and editing here, not tools
    await page.keyboard.type("TVx");

    await page.keyboard.press("Backspace");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-draw", "text");

    await page.keyboard.press("Enter");

    await page.keyboard.type("two");

    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(page.getByTestId("text-input")).toBeHidden();

    const made = await sourceText(page);

    expect(made).toContain('<text font-family="sans-serif" font-size="6" x="60" y="50"><tspan x="60" dy="0">TV</tspan><tspan x="60" dy="1.2em">two</tspan></text></svg>');

    const [position, size] = (history as string).split("/").map(Number);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", `${position + 1}/${size + 1}`);

    // back to whole objects: the text is an object like any other, with a plain box (it is simple)
    await page.getByTestId("tool-select").click();

    await clickAt(page, "svg svg svg > text", { x: 61, y: 49 });

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "<text>");

    await expect(page.getByTestId("selection-outline-0")).toHaveAttribute("data-sealed", "false");

    // its font in the panel
    await expect(page.getByTestId("text-family")).toHaveValue("sans-serif");

    await page.getByTestId("text-bold").click();

    expect(await sourceText(page)).toContain('<text font-family="sans-serif" font-size="6" x="60" y="50" font-weight="bold">');

    // double click: its characters again; Esc leaves it as it was
    const before = await sourceText(page);

    await page.waitForTimeout(400);

    await doubleClickAt(page, "svg svg svg > text", { x: 61, y: 49 });

    await expect(page.getByTestId("text-input")).toHaveValue("TV\ntwo");

    await page.keyboard.type("gone");

    await page.keyboard.press("Escape");

    expect(await sourceText(page)).toBe(before);

    // undo: the bold, then the text itself
    await page.getByTestId("canvas").focus();

    await page.keyboard.press("ControlOrMeta+Z");

    await page.keyboard.press("ControlOrMeta+Z");

    expect(await sourceText(page)).toBe(THREE);
  });

  test("path operations: reverse, open and close, break apart and combine are steps which undo to the identical text", async ({ page }) => {
    await openPage(page, "/index.html");

    const RING = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">\n  <path id="ring" d="M10 10 H50 V50 H10 Z M20 20 V40 H40 V20 Z" fill="teal" fill-rule="evenodd"/>\n  <rect id="box" x="60" y="10" width="20" height="20"/>\n</svg>';

    await openDrawing(page, RING);

    // a shape which is not a path: no path operations for it
    await clickAt(page, "#box", { x: 70, y: 20 });

    await expect(page.getByTestId("path-reverse")).toBeDisabled();

    await clickAt(page, "#ring", { x: 15, y: 15 });

    await expect(page.getByTestId("path-reverse")).toBeEnabled();

    await expect(page.getByTestId("path-combine")).toBeDisabled();

    await page.getByTestId("path-reverse").click();

    // each subpath goes the other way round (a closed one then starts at what was its last corner)
    expect(await sourceText(page)).toContain('d="M10 50 L50 50 L50 10 L10 10 Z M40 20 L40 40 L20 40 L20 20 Z"');

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(RING);

    await page.getByTestId("path-open").click();

    expect(await sourceText(page)).toContain('d="M10 10 L50 10 L50 50 L10 50 L10 10 M20 20 L20 40 L40 40 L40 20 L20 20"');

    // open ends lying on each other: joined, closed again
    await page.getByTestId("path-join").click();

    expect(await sourceText(page)).toContain('d="M10 10 L50 10 L50 50 L10 50 L10 10 Z M20 20 L20 40 L40 40 L40 20 L20 20 Z"');

    await page.getByTestId("undo").click();

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(RING);

    // break apart: two paths with the same paint, the second with an id of its own, both selected
    await page.getByTestId("path-break").click();

    expect(await sourceText(page)).toContain('<path id="ring" d="M10 10 L50 10 L50 50 L10 50 Z" fill="teal" fill-rule="evenodd"/><path id="ring-2" d="M20 20 L20 40 L40 40 L40 20 Z" fill="teal" fill-rule="evenodd"/>');

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "ring ring-2");

    // and back into one: the hole is a hole again
    await page.getByTestId("path-combine").click();

    expect(await sourceText(page)).toContain('<path id="ring-2" d="M10 10 L50 10 L50 50 L10 50 Z M20 20 L20 40 L40 40 L40 20 Z" fill="teal" fill-rule="evenodd"/>');

    expect(await inTree(page, "path")).toBe(1);

    await page.getByTestId("undo").click();

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(RING);
  });

  test("clip: the topmost of two selected objects becomes the clip of the other, as one step", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await clickAt(page, "#a", { x: 8, y: 8 });

    await expect(page.getByTestId("sel-clip")).toBeDisabled();

    await expect(page.getByTestId("sel-release")).toBeDisabled();

    await page.keyboard.down("Shift");

    await clickAt(page, "#b", { x: 45, y: 45 });

    await page.keyboard.up("Shift");

    await page.getByTestId("sel-clip").click();

    const clipped = await sourceText(page);

    // "b" stood on top: it is the clip of "a" now, and "a" is what stays selected
    expect(clipped).toContain('<defs><clipPath id="clip"><rect id="b" x="20" y="20" width="30" height="30" fill="tomato"/></clipPath></defs>');

    expect(clipped).toContain('<rect id="a" x="5" y="5" width="30" height="30" fill="steelblue" clip-path="url(#clip)"/>');

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "a");

    await expect(page.getByTestId("sel-release")).toBeEnabled();

    // of "a" only the part under "b" is there: its top left corner is not hit any more
    const hit = async (x: number, y: number): Promise<string> => {
      const point = await pointOf(page, "#a", { x, y });

      return page.getByTestId("artwork").evaluate((host, at) => {
        const found = (host.shadowRoot as ShadowRoot).elementsFromPoint(at.x, at.y).find((element) => element.id !== "");

        return found === undefined ? "" : found.id;
      }, point);
    };

    expect(await hit(8, 8)).toBe("");

    expect(await hit(28, 28)).toBe("a");

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(THREE);
  });

  test("offset: grow, shrink and outline stroke add a new path and keep the original", async ({ page }) => {
    await openPage(page, "/index.html");

    await openDrawing(page, THREE);

    await clickAt(page, "#a", { x: 8, y: 8 });

    await page.getByTestId("offset-distance").fill("5");

    await page.getByTestId("offset-shrink").click();

    // "a" is a square of 30: 5 in from every side
    const shrunk = await sourceText(page);

    expect(shrunk).toContain('<rect id="a" x="5" y="5" width="30" height="30" fill="steelblue"/><path id="a-2" d="M10 10 L30 10 L30 30 L10 30 Z" fill="steelblue"/>');

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-selection", "a-2");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "2/3");

    // more than there is
    await clickAt(page, "#a", { x: 8, y: 8 });

    await page.getByTestId("offset-distance").fill("20");

    await page.getByTestId("offset-shrink").click();

    await expect(page.locator("popover-toaster")).toContainText("Not done: nothing is left at that distance");

    expect(await sourceText(page)).toBe(shrunk);

    await page.getByTestId("offset-distance").fill("x");

    await page.getByTestId("offset-grow").click();

    await expect(page.locator("popover-toaster")).toContainText("the distance has to be a number greater than 0");

    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toBe(THREE);

    // the line inside of the group: the outline of its stroke, in the coordinates of the group
    await page.getByTestId("layers-row-p").click();

    await page.getByTestId("offset-distance").fill("4");

    await page.getByTestId("offset-stroke").click();

    const outlined = await sourceText(page);

    // from -8 to 8 at y 5, 4 wide with round ends: between y 3 and 7, from x -10 to 10
    expect(outlined).toMatch(/<path id="p" d="M-8 5 L8 5" stroke="black" stroke-width="3"\/><path id="p-2" d="M[-\d. ]+( L[-\d. ]+)+ Z" stroke="black" stroke-width="3"\/>/);

    const box = await page.getByTestId("artwork").evaluate((host) => {
      const rect = ((host.shadowRoot as ShadowRoot).querySelector('[id="p-2"]') as SVGGraphicsElement).getBBox();

      return [rect.x, rect.y, rect.width, rect.height].map((value) => Math.round(value * 10) / 10);
    });

    expect(box).toEqual([-10, 3, 20, 4]);
  });

  test("broken text is not a step of history", async ({ page }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL);

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "1/2");

    await page.waitForTimeout(750);

    await typeSource(page, SMALL.replace('rx="3"/>', 'rx="3">'));

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "error");

    await expect(page.getByTestId("canvas")).toHaveAttribute("data-history", "1/2");

    // undo from the broken text returns to the last step before it, and the error is gone
    await page.getByTestId("undo").click();

    expect(await sourceText(page)).toContain("M535.6 85.7c-21.9-21.9");

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "none");
  });

  test("the document is always in the link: reload and a copied link give the same document", async ({ page, context }) => {
    await openPage(page, "/index.html");

    await typeSource(page, SMALL);

    // the link is written a moment after the change: wait for the one carrying this very text
    // (the write of the document the page opened with may still be on its way)
    const packed = await page.evaluate((text) => (window as unknown as { LZString: { compressToEncodedURIComponent: (value: string) => string } }).LZString.compressToEncodedURIComponent(text), SMALL);

    await expect.poll(() => new URL(page.url()).searchParams.get("svg")).toBe(decodeURIComponent(packed));

    await expect(page).toHaveURL(/[?&]svg=[A-Za-z0-9+\-$]+/);

    const link = page.url();

    expect(link).not.toContain("viewBox");

    await expect(page.getByTestId("url-length")).toHaveText(String(link.length));

    await page.reload();

    await expect(page.locator("body")).toHaveAttribute("data-ready", "true");

    expect(await sourceText(page)).toBe(SMALL);

    expect(await inTree(page, "#box")).toBe(1);

    // nothing to undo right after opening a link
    await expect(page.getByTestId("undo")).toBeDisabled();

    const other = await context.newPage();

    await openPage(other, link);

    await expect(other.getByTestId("frame-label")).toHaveText("0 0 24 24 · from viewBox");

    await other.close();

    // undo changes the link too
    await page.getByTestId("doc-viewbox").fill("0 0 30 30");

    await page.getByTestId("doc-viewbox").blur();

    await expect(page).not.toHaveURL(link);

    await page.getByTestId("undo").click();

    await expect(page).toHaveURL(link);
  });

  test("a damaged or hostile link does no harm", async ({ page }) => {
    const dialogs: string[] = [];

    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());

      await dialog.dismiss();
    });

    await openPage(page, "/index.html?svg=this-is-not-a-document");

    expect(await sourceText(page)).toContain("M535.6 85.7c-21.9-21.9");

    // a link carrying a document with a script: build it the way the editor does, then open it
    const hostile = await page.evaluate(() => {
      const lz = (window as unknown as { LZString: { compressToEncodedURIComponent: (text: string) => string } }).LZString;

      return lz.compressToEncodedURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="window.__pwned=true;alert(1)"><script>window.__pwned=true;alert(2)</script><rect id="ok" width="5" height="5"/></svg>');
    });

    await openPage(page, `/index.html?svg=${hostile}`);

    expect(await inTree(page, "#ok")).toBe(1);

    expect(await inTree(page, "script")).toBe(0);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "warning");

    expect(dialogs).toEqual([]);

    expect(await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned)).toBeUndefined();
  });

  test("a link grown too long is reported as a warning", async ({ page }) => {
    await openPage(page, "/index.html");

    // random looking path data compresses badly
    let d = "";

    for (let i = 0; i < 1400; i += 1) {
      d += `L${(i * 7919) % 997}.${(i * 104729) % 89} ${(i * 15485863) % 991}.${(i * 32452843) % 97}`;
    }

    await typeSource(page, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><path d="M0 0${d}"/></svg>`);

    await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-worst", "warning");

    await page.getByTestId("tab-problems").click();

    await expect(page.getByTestId("problems-list")).toContainText("it may stop opening");

    expect(Number(await page.getByTestId("url-length").textContent())).toBeGreaterThan(6000);
  });

  test("a narrow window gets a note instead of a broken layout", async ({ page }) => {
    await openPage(page, "/index.html");

    await expect(page.getByTestId("editor-narrow")).toBeHidden();

    await page.setViewportSize({ width: 800, height: 700 });

    await expect(page.getByTestId("editor-narrow")).toBeVisible();

    await expect(page.getByTestId("editor")).toBeHidden();

    await page.setViewportSize({ width: 1280, height: 720 });

    await expect(page.getByTestId("editor")).toBeVisible();
  });
});
