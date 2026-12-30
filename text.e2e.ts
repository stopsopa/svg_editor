/**
 * E2E of text.html - case study of text.lib.ts: text typed with the real keyboard.
 *   - a click on empty canvas starts a text there; the real text follows every keystroke; one session is one step (X9)
 *   - X1 <, & and " stay characters and the file stays valid
 *   - X2 two spaces are kept (measured: the text is wider than with one)
 *   - X3 Enter makes a second line, lower on screen
 *   - X4 a complex text is not opened, the reason is said, the file is untouched
 *   - X5 the box to type in stands under the text also inside of a rotated and scaled group
 *   - X6 another alignment does not move the text
 *   - X7 a text left empty is removed; Esc gives the text back as it was; a click outside keeps
 *   - font, size, bold and italic are written onto the text
 *
 * Run all e2e tests:
 *   /bin/bash xx e2e
 *
 * Run only this file (headed locally, headless when CI=true or HEADLESS=true):
 *   ./node_modules/.bin/playwright test text.e2e.ts
 *
 * Run single test from this file by title:
 *   ./node_modules/.bin/playwright test text.e2e.ts -g "X6"
 *
 * Debug with inspector:
 *   ./node_modules/.bin/playwright test text.e2e.ts --debug
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { openPage } from "./e2e.helpers.ts";

type Rect = { left: number; top: number; right: number; bottom: number; width: number };

const text = async (page: Page): Promise<string> => {
  const value = await page.getByTestId("tx-source").textContent();

  return value || "";
};

async function rectOf(page: Page, selector: string): Promise<Rect> {
  await page.getByTestId("tx-canvas").scrollIntoViewIfNeeded();

  return page.getByTestId("tx-artwork").evaluate((host, css) => {
    const rect = ((host.shadowRoot as ShadowRoot).querySelector(css) as Element).getBoundingClientRect();

    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width };
  }, selector);
}

/**
 * A point of the drawing (its own units) in the window.
 */
async function at(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  await page.getByTestId("tx-canvas").scrollIntoViewIfNeeded();

  return page.getByTestId("tx-artwork").evaluate(
    (host, point) => {
      const matrix = ((host.shadowRoot as ShadowRoot).querySelector("svg") as SVGSVGElement).getScreenCTM() as DOMMatrix;

      return { x: point.x * matrix.a + matrix.e, y: point.y * matrix.d + matrix.f };
    },
    { x, y },
  );
}

/**
 * A click on the first letter of a text (the middle of its box may be a gap between letters).
 */
async function clickText(page: Page, id: string): Promise<void> {
  // first: the point is measured in the window as it is when clicked
  await page.getByTestId("tx-canvas").scrollIntoViewIfNeeded();

  const point = await page.getByTestId("tx-artwork").evaluate((host, css) => {
    const element = (host.shadowRoot as ShadowRoot).querySelector(css) as SVGTextElement;

    const letter = element.getExtentOfChar(0);

    const matrix = element.getScreenCTM() as DOMMatrix;

    const x = letter.x + letter.width / 2;

    const y = letter.y + letter.height / 2;

    return { x: x * matrix.a + y * matrix.c + matrix.e, y: x * matrix.b + y * matrix.d + matrix.f };
  }, `#${id}`);

  await page.mouse.click(point.x, point.y);
}

const NEW = 'font-family="sans-serif" font-size="6" x="150" y="70"';

test.describe("text.e2e.ts", () => {
  test("a click starts a text there; the real text follows every keystroke; the session is one step (X9)", async ({ page }) => {
    await openPage(page, "/text.html");

    const point = await at(page, 150, 70);

    await page.mouse.click(point.x, point.y);

    await expect(page.getByTestId("tx-input")).toBeFocused();

    await page.keyboard.type("Hello");

    // while typing: already in the drawing, not yet in history
    expect(await text(page)).toContain(`<text ${NEW}>Hello</text></svg>`);

    await expect(page.getByTestId("tx-commits")).toHaveText("0");

    await page.keyboard.type(" there");

    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(page.getByTestId("tx-input")).toBeHidden();

    expect(await text(page)).toContain(`<text ${NEW}>Hello there</text></svg>`);

    // eleven keystrokes, one step
    await expect(page.getByTestId("tx-commits")).toHaveText("1");

    await expect(page.getByTestId("tx-editing")).toHaveText("nothing");
  });

  test("X1: <, & and quotes stay characters, the file stays valid", async ({ page }) => {
    await openPage(page, "/text.html");

    const point = await at(page, 150, 70);

    await page.mouse.click(point.x, point.y);

    await page.keyboard.type('<b>&"x"</b>');

    await page.keyboard.press("ControlOrMeta+Enter");

    const file = await text(page);

    expect(file).toContain(`<text ${NEW}>&lt;b&gt;&amp;"x"&lt;/b&gt;</text>`);

    // drawn literally: no element was made of it
    const drawn = await page.getByTestId("tx-artwork").evaluate((host) => {
      const element = (host.shadowRoot as ShadowRoot).querySelector("svg > text:last-of-type") as Element;

      return `${element.textContent}|${element.children.length}`;
    });

    expect(drawn).toBe('<b>&"x"</b>|0');

    // and the file can be read again
    const valid = await page.evaluate((source) => new DOMParser().parseFromString(source, "image/svg+xml").querySelector("parsererror") === null, file);

    expect(valid).toBe(true);
  });

  test("X2: two spaces are kept: the text is wider than with one", async ({ page }) => {
    await openPage(page, "/text.html");

    await clickText(page, "plain");

    await expect(page.getByTestId("tx-input")).toHaveValue("plain");

    await page.keyboard.press("ControlOrMeta+A");

    await page.keyboard.type("a b");

    const one = await rectOf(page, "#plain");

    expect(await text(page)).not.toContain("xml:space");

    await page.keyboard.press("ControlOrMeta+A");

    await page.keyboard.type("a    b");

    const four = await rectOf(page, "#plain");

    expect(four.width).toBeGreaterThan(one.width + 2);

    expect(await text(page)).toContain('<text id="plain" x="10" y="20" font-family="sans-serif" font-size="10" xml:space="preserve">a    b</text>');
  });

  test("X3: Enter makes a second line, lower on screen; removing the break makes one line again", async ({ page }) => {
    await openPage(page, "/text.html");

    await clickText(page, "plain");

    // the caret to the end of what is there (the End key means something else on a mac)
    await page.getByTestId("tx-input").evaluate((element) => {
      const input = element as HTMLTextAreaElement;

      input.setSelectionRange(input.value.length, input.value.length);
    });

    await page.keyboard.press("Enter");

    await page.keyboard.type("text");

    expect(await text(page)).toContain('<text id="plain" x="10" y="20" font-family="sans-serif" font-size="10"><tspan x="10" dy="0">plain</tspan><tspan x="10" dy="1.2em">text</tspan></text>');

    const first = await rectOf(page, "#plain tspan:nth-of-type(1)");

    const second = await rectOf(page, "#plain tspan:nth-of-type(2)");

    expect(second.top).toBeGreaterThan(first.top + 10);

    expect(Math.abs(second.left - first.left)).toBeLessThanOrEqual(0.5);

    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(page.getByTestId("tx-commits")).toHaveText("1");

    // open again: the lines come back as lines
    await clickText(page, "plain");

    await expect(page.getByTestId("tx-input")).toHaveValue("plain\ntext");

    await page.keyboard.press("ControlOrMeta+A");

    await page.keyboard.type("one line");

    await page.keyboard.press("ControlOrMeta+Enter");

    expect(await text(page)).toContain('font-size="10">one line</text>');
  });

  test("X4: a complex text is not opened, the reason is said, the file is untouched", async ({ page }) => {
    await openPage(page, "/text.html");

    const before = await text(page);

    await clickText(page, "spread");

    await expect(page.getByTestId("tx-warning")).toHaveText('this text is not edited here: x="10 20 30 40 50 60" places letters one by one');

    await expect(page.getByTestId("tx-input")).toBeHidden();

    expect(await text(page)).toBe(before);

    await expect(page.getByTestId("tx-commits")).toHaveText("0");
  });

  test("X5: the box to type in stands under the text, also inside of a rotated and scaled group", async ({ page }) => {
    await openPage(page, "/text.html");

    for (const id of ["plain", "tilted"]) {
      await clickText(page, id);

      await expect(page.getByTestId("tx-editing")).toHaveText(id);

      const drawn = await rectOf(page, `#${id}`);

      const box = (await page.getByTestId("tx-input").boundingBox()) as { x: number; y: number; width: number; height: number };

      // starts at the left edge of the text, right below it
      expect(Math.abs(box.x - drawn.left)).toBeLessThanOrEqual(2);

      expect(box.y - drawn.bottom).toBeGreaterThanOrEqual(0);

      expect(box.y - drawn.bottom).toBeLessThanOrEqual(12);

      await page.keyboard.press("Escape");
    }
  });

  test("X6: another alignment does not move the text", async ({ page }) => {
    await openPage(page, "/text.html");

    await clickText(page, "plain");

    await page.keyboard.press("ControlOrMeta+Enter");

    const before = await rectOf(page, "#plain");

    await expect(page.getByTestId("tx-anchor-start")).toHaveAttribute("aria-pressed", "true");

    for (const anchor of ["middle", "end", "start"]) {
      await page.getByTestId(`tx-anchor-${anchor}`).click();

      await expect(page.getByTestId(`tx-anchor-${anchor}`)).toHaveAttribute("aria-pressed", "true");

      const after = await rectOf(page, "#plain");

      expect(Math.abs(after.left - before.left), anchor).toBeLessThanOrEqual(0.5);

      expect(Math.abs(after.right - before.right), anchor).toBeLessThanOrEqual(0.5);
    }

    // x really was moved to where each alignment counts from
    await page.getByTestId("tx-anchor-end").click();

    expect(await text(page)).toMatch(/<text id="plain" x="3\d(\.\d+)?" y="20" font-family="sans-serif" font-size="10" text-anchor="end">plain<\/text>/);
  });

  test("X7: a text left empty is removed; Esc gives it back as it was; a click outside keeps", async ({ page }) => {
    await openPage(page, "/text.html");

    const initial = await text(page);

    // a click and nothing typed: nothing in the file, nothing in history
    const point = await at(page, 150, 70);

    await page.mouse.click(point.x, point.y);

    await page.keyboard.press("ControlOrMeta+Enter");

    expect(await text(page)).toBe(initial);

    await expect(page.getByTestId("tx-commits")).toHaveText("0");

    // Esc after typing over an existing text
    await clickText(page, "plain");

    await page.keyboard.press("ControlOrMeta+A");

    await page.keyboard.type("changed");

    expect(await text(page)).toContain(">changed</text>");

    await page.keyboard.press("Escape");

    expect(await text(page)).toBe(initial);

    await expect(page.getByTestId("tx-commits")).toHaveText("0");

    // a click outside keeps what was typed
    await clickText(page, "plain");

    await page.keyboard.press("ControlOrMeta+A");

    await page.keyboard.type("kept");

    const away = await at(page, 100, 80);

    await page.mouse.click(away.x, away.y);

    await expect(page.getByTestId("tx-input")).toBeHidden();

    expect(await text(page)).toContain(">kept</text>");

    await expect(page.getByTestId("tx-commits")).toHaveText("1");

    // everything deleted: the element goes, as one step
    await clickText(page, "plain");

    await page.keyboard.press("ControlOrMeta+A");

    await page.keyboard.press("Backspace");

    await page.keyboard.press("ControlOrMeta+Enter");

    expect(await text(page)).not.toContain('id="plain"');

    await expect(page.getByTestId("tx-commits")).toHaveText("2");
  });

  test("font, size, bold and italic are written onto the text; a font which is not in the list stays offered", async ({ page }) => {
    await openPage(page, "/text.html");

    await clickText(page, "plain");

    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(page.getByTestId("tx-family")).toHaveValue("sans-serif");

    await expect(page.getByTestId("tx-size")).toHaveValue("10");

    await expect(page.getByTestId("tx-note")).toContainText("The font is not embedded");

    await page.getByTestId("tx-family").selectOption("Georgia");

    await page.getByTestId("tx-size-16").click();

    await page.getByTestId("tx-bold").click();

    await page.getByTestId("tx-italic").click();

    expect(await text(page)).toContain('<text id="plain" x="10" y="20" font-family="Georgia" font-size="16" font-weight="bold" font-style="italic">plain</text>');

    await expect(page.getByTestId("tx-bold")).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("tx-bold").click();

    expect(await text(page)).toContain('font-size="16" font-style="italic">plain</text>');

    await page.getByTestId("tx-size").fill("-3");

    await page.getByTestId("tx-size").blur();

    await expect(page.getByTestId("tx-size")).toHaveValue("16");
  });
});
