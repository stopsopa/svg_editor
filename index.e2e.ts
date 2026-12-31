/**
 * E2E of the whole editor (index.html): tools work on a real document, source, layers, url and history stay together.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test index.e2e.ts
 */
import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import LZString from "lz-string";
import {
  centreOf,
  drag,
  expectNoProblems,
  gap,
  openPage,
  setSource,
  sourceText,
  whereIs,
  colorAt,
  dragNumber,
} from "./e2e.helpers.ts";

const FILE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect id="a" x="10" y="10" width="20" height="20" fill="#fbbc04"/><g id="g" transform="translate(50 50)"><circle id="c" cx="0" cy="0" r="8" fill="#1a73e8"/><path id="p" d="M10 10 h20 v10" fill="none" stroke="#202124" stroke-width="2"/></g></svg>`;

const config = JSON.parse(fs.readFileSync("config.json", "utf8"));

const link = (text: string): string => `/index.html#${LZString.compressToEncodedURIComponent(text)}`;

async function open(page: Page, text = FILE) {
  await openPage(page, link(text));
  const canvas = page.getByTestId("canvas");
  return {
    canvas,
    el: (id: string) => canvas.locator(`#${id}`),
    /** place in units of the element */
    at: (id: string, x: number, y: number) => whereIs(canvas.locator(`#${id}`), x, y),
  };
}

test("opens a document from the url: source, layers, canvas", async ({ page }) => {
  const { el } = await open(page);
  expect(await sourceText(page)).toBe(FILE);
  await expect(el("a")).toBeVisible();
  await expect(page.getByTestId("tree-row")).toHaveCount(4);
  await expect(page.getByTestId("tab-problems")).toHaveText("Problems");
  await expect(page.getByTestId("url-length")).toHaveText(/^url \d{3}$/);
  expectNoProblems(page);
});

test("select, move by coordinates, one undo for the whole drag, link restores the document", async ({ page }) => {
  const { at, el } = await open(page);
  const from = await at("a", 20, 20);
  const to = await at("a", 40, 25);
  await drag(page, from, to);
  await expect(el("a")).toHaveAttribute("x", "30");
  await expect(el("a")).toHaveAttribute("y", "15");
  expect(await sourceText(page)).toBe(FILE.replace('x="10" y="10"', 'x="30" y="15"'));
  await expect(page).toHaveURL(/#[\w+$-]{100,}$/);
  await page.waitForTimeout(350);
  const url = page.url();
  await page.keyboard.press("ControlOrMeta+z");
  expect(await sourceText(page)).toBe(FILE);
  await expect(page.getByTestId("undo")).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(el("a")).toHaveAttribute("x", "30");
  await openPage(page, url);
  await expect(el("a")).toHaveAttribute("x", "30");
});

test("undo from the source after a change on the canvas, one history", async ({ page }) => {
  const { at, el } = await open(page);
  await drag(page, await at("a", 20, 20), await at("a", 40, 20));
  await setSource(page, (text) => text.replace("#fbbc04", "#00ff00"));
  await expect(el("a")).toHaveAttribute("fill", "#00ff00");
  await page.getByTestId("source").locator("textarea").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(el("a")).toHaveAttribute("fill", "#fbbc04");
  await expect(el("a")).toHaveAttribute("x", "30");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(el("a")).toHaveAttribute("x", "10");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  expect(await sourceText(page)).toBe(FILE.replace('x="10"', 'x="30"').replace("#fbbc04", "#00ff00"));
});

test("group is one thing, double click goes inside, double click on a path edits its points", async ({ page }) => {
  const { at, el, canvas } = await open(page);
  const circle = await at("c", 0, 0);
  await page.mouse.click(circle.x, circle.y);
  await expect(page.locator(".tree-row.selected")).toHaveAttribute("data-name", "g#g");
  await page.mouse.dblclick(circle.x, circle.y);
  await expect(page.locator(".tree-row.selected")).toHaveAttribute("data-name", "circle#c");
  const line = await at("p", 20, 10);
  await page.mouse.dblclick(line.x, line.y);
  await expect(canvas).toHaveAttribute("data-tool", "node");
  await expect(canvas.locator('[data-hit="anchor"]')).toHaveCount(3);
  await drag(page, await at("p", 30, 10), await at("p", 35, 5));
  await expect(el("p")).toHaveAttribute("d", "M10 10 l25 -5 l-5 15");
  expect(await sourceText(page)).toContain('d="M10 10 l25 -5 l-5 15"');
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(canvas).toHaveAttribute("data-tool", "select");
  expectNoProblems(page);
});

test("scale and rotate with handles, the element ends under the mouse", async ({ page }) => {
  const { at, el, canvas } = await open(page);
  const middle = await at("a", 20, 20);
  await page.mouse.click(middle.x, middle.y);
  const corner = await centreOf(canvas.getByTestId("transform-se"));
  await drag(page, corner, { x: corner.x + 60, y: corner.y + 30 });
  await expect(el("a")).not.toHaveAttribute("transform");
  await expect(el("a")).toHaveAttribute("x", "10");
  expect(Number(await el("a").getAttribute("width"))).toBeGreaterThan(21);
  const box = await el("a").boundingBox();
  const end = { x: (box?.x as number) + (box?.width as number), y: (box?.y as number) + (box?.height as number) };
  expect(gap(end, { x: corner.x - 6 + 60, y: corner.y - 6 + 30 })).toBeLessThan(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(el("a")).toHaveAttribute("width", "20");
  const knob = await centreOf(canvas.getByTestId("transform-rotate"));
  await drag(page, knob, { x: middle.x + 150, y: middle.y - 146 }, ["Shift"]);
  await expect(el("a")).toHaveAttribute("transform", "rotate(45 20 20)");
  expect(gap(await centreOf(el("a")), middle)).toBeLessThan(0.7);
});

test("pen draws under the mouse, also inside of a transformed group", async ({ page }) => {
  const { at, canvas } = await open(page, FILE.replace("translate(50 50)", "translate(50 50) rotate(30) scale(2)"));
  const circle = await at("c", 0, 0);
  await page.mouse.dblclick(circle.x, circle.y); // into the group
  await page.keyboard.press("p");
  const spots = [
    { x: circle.x - 120, y: circle.y - 60 },
    { x: circle.x - 60, y: circle.y - 100 },
    { x: circle.x - 40, y: circle.y - 20 },
  ];
  for (const { x, y } of spots) {
    await page.mouse.click(x, y);
  }
  await page.mouse.click(spots[0].x, spots[0].y);
  const created = canvas.locator("#g > path").last();
  expect(await created.getAttribute("d")).toMatch(/^M[-\d. ]+L[-\d. ]+L[-\d. ]+Z$/);
  const n = ((await created.getAttribute("d")) as string).match(/-?[\d.]+/g)?.map(Number) as number[];
  for (const i of [0, 1, 2]) {
    expect(gap(await whereIs(created, n[i * 2], n[i * 2 + 1]), spots[i])).toBeLessThan(0.7);
  }
  await page.keyboard.press("ControlOrMeta+z");
  await expect(canvas.locator("#g > path")).toHaveCount(1);
});

test("shapes, conversion to path is one-way with undo offered", async ({ page }) => {
  const { canvas, at } = await open(page);
  await page.keyboard.press("r");
  const from = await at("a", 60, 10);
  const to = await at("a", 80, 30);
  await drag(page, from, to);
  await expect(canvas.locator('rect[stroke="currentColor"]')).toHaveCount(1);
  await page.keyboard.press("v");
  const before = await sourceText(page);
  const button = page.getByTestId("action-toPath");
  await button.hover();
  await expect(page.getByTestId("tooltip")).toContainText("One-way");
  await expect(page.getByTestId("tooltip")).toContainText("Changes a rectangle");
  await button.click();
  await expect(canvas.locator('rect[stroke="currentColor"]')).toHaveCount(0);
  await page.locator("popover-toaster").getByText("Undo").click();
  expect(await sourceText(page)).toBe(before);
});

test("bigger drawing pasted to the source is fitted, a zoom chosen by the user stays when only a shape changes", async ({
  page,
}) => {
  const { canvas } = await open(
    page,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4h9v9z"/></svg>`,
  );
  const whole = async () => {
    const [stage, frame] = [await canvas.boundingBox(), await canvas.getByTestId("frame").boundingBox()];
    if (!stage || !frame) {
      return false;
    }
    const inside =
      frame.x >= stage.x &&
      frame.y >= stage.y &&
      frame.x + frame.width <= stage.x + stage.width &&
      frame.y + frame.height <= stage.y + stage.height;
    return inside && Math.max(frame.width / stage.width, frame.height / stage.height) > 0.5;
  };
  expect(await whole()).toBe(true);
  const big = `<svg xmlns="http://www.w3.org/2000/svg" width="448" height="512" viewBox="0 0 448 512"><path id="p" d="M100 100h200v300z"/></svg>`;
  await setSource(page, () => big);
  await expect.poll(whole).toBe(true);
  const middle = await whereIs(canvas.locator(".area #p"), 280, 200);
  expect(await colorAt(page, middle)).toBe("0,0,0");
  await page.getByTestId("undo").click();
  await expect.poll(whole).toBe(true);
  await page.getByTestId("redo").click();
  await expect.poll(whole).toBe(true);

  await page.getByTestId("tab-document").click();
  await page.getByTestId("view-zoom-in").click();
  await page.getByTestId("view-zoom-in").click();
  const zoom = await page.getByTestId("zoom").textContent();
  await setSource(page, (text) => text.replace("h200", "h150"));
  await expect(page.getByTestId("zoom")).toHaveText(zoom as string);
});

test("undo and redo: icons with a name and a tooltip", async ({ page }) => {
  await open(page);
  for (const id of ["undo", "redo"]) {
    const button = page.getByTestId(id);
    await expect(button.locator("svg")).toBeVisible();
    await expect(button).toHaveAccessibleName(id);
    await expect(button).toHaveAttribute("data-tip", new RegExp(`^${id} .*Z\n`));
  }
});

test("links to icons, everything in the toolbar fits also in the narrowest window", async ({ page }) => {
  await open(page);
  await expect(page.getByTestId("header-link-protocol")).toHaveAttribute("href", "web+icons://");
  const icons = page.getByTestId("header-link-icons");
  await expect(icons).toHaveAttribute("href", "https://stopsopa.github.io/pages/services/icons/index.html");
  await expect(icons).toHaveAttribute("target", "_blank");
  for (const width of [config.viewport.minWindowWidthPx, 1280, 1700]) {
    await page.setViewportSize({ width, height: 800 });
    const outside = await page.locator("header button, header a, header [data-testid=zoom]").evaluateAll((all) =>
      all
        .filter((e) => {
          const { left, right, top, bottom, width: w } = e.getBoundingClientRect();
          const header = (e.closest("header") as HTMLElement).getBoundingClientRect();
          return w > 0 && (left < 0 || right > window.innerWidth || top < header.top || bottom > header.bottom);
        })
        .map((e) => (e as HTMLElement).dataset.testid),
    );
    expect(outside, String(width)).toEqual([]);
    const height = await page.locator("header").evaluate((e) => e.getBoundingClientRect().height);
    expect(height, String(width)).toBeLessThan(90);
  }
});

test("add icon: link to the form with the current drawing, in a new tab", async ({ page }) => {
  await open(page);
  const link = page.getByTestId("add-icon");
  await expect(link).toHaveAttribute("target", "_blank");
  const drawing = async () => {
    const { origin, pathname, search, hash } = new URL((await link.getAttribute("href")) as string);
    expect(`${origin}${pathname}${search}`).toBe("https://stopsopa.github.io/svg/add.html");
    // the same way in which the form reads it
    return new URLSearchParams(hash.slice(1)).get("svg");
  };
  expect(await drawing()).toBe(await sourceText(page));
  await setSource(page, (text) => text.replace("#fbbc04", "#00ff00").replace('id="a"', 'id="a+b &amp; ż"'));
  expect(await drawing()).toBe(await sourceText(page));
  expect(await drawing()).toContain("#00ff00");
});

test("every button says what it is for when the mouse is over it, also an inactive one", async ({ page }) => {
  test.setTimeout(30000);
  await page.setViewportSize({ width: 1400, height: 1700 });
  const { canvas, el } = await open(
    page,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><defs><linearGradient id="gr"><stop stop-color="red"/><stop offset="1"/></linearGradient></defs><rect id="a" x="5" y="5" width="30" height="30" fill="url(#gr)"/><g><text id="t" x="40" y="60">Abc</text></g></svg>`,
  );
  const silent: string[] = [];
  const seen = new Set<string>();
  // hovering waits for the tooltip, so names are collected first and a few kinds are really hovered
  const look = async () => {
    const list = await page.locator("button:visible, a:visible").evaluateAll((all) =>
      all.map((e) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        const { dataset, textContent } = e as HTMLElement;
        const at = document.elementFromPoint(x + width / 2, y + height / 2);
        return {
          name: dataset.testid || dataset.do || dataset.removeStop || textContent?.trim() || "?",
          // the mouse gets to it, not to what is under it
          reached: at !== null && e.contains(at),
          tip: dataset.tip || "",
        };
      }),
    );
    for (const { name, reached, tip } of list) {
      seen.add(name);
      // has a card of its own
      if (name !== "tips-help-button" && !(reached && tip.length > 2)) {
        silent.push(`${name}: ${reached ? "" : "not reached "}"${tip}"`);
      }
    }
  };
  const select = (id: string) => page.locator(`[data-name$="#${id}"] .tree-name`).click();
  await look();
  await select("a");
  await look();
  await expect(el("a")).toHaveCount(1);
  await select("t");
  await expect(page.getByTestId("text-bold")).toBeVisible();
  await look();
  await page.getByTestId("tab-document").click();
  await look();
  expect(silent).toEqual([]);
  expect(seen.size).toBeGreaterThan(50);

  await page.getByTestId("tab-properties").click();
  const tooltip = page.getByTestId("tooltip");
  for (const [name, text] of [
    ["action-unite", "Joins shapes into one."],
    ["action-trim", "Can't be used now"],
    ["undo", "One history"],
  ]) {
    await page.getByTestId(name).hover({ force: true });
    await expect(tooltip).toContainText(text);
    await expect(tooltip).toBeVisible();
  }
  // still inactive
  const before = await sourceText(page);
  await page.getByTestId("action-unite").click({ force: true });
  expect(await sourceText(page)).toBe(before);
  await expect(canvas).toBeVisible();
});

test("actions: icons with a name, a tooltip saying what they do, only one-way ones are red", async ({ page }) => {
  const { at } = await open(page);
  const spot = await at("a", 20, 20);
  await page.mouse.click(spot.x, spot.y);
  const buttons = await page.locator("[data-action]").evaluateAll((list) =>
    list.map((e) => {
      const [r, , b] = (getComputedStyle(e).color.match(/\d+/g) || []).map(Number);
      const { action, tip, oneWay } = (e as HTMLElement).dataset;
      return { action, lines: tip?.split("\n").length || 0, name: e.ariaLabel, red: r > b, oneWay: oneWay === "" };
    }),
  );
  expect(buttons.length).toBeGreaterThan(20);
  for (const { action, lines, name, red, oneWay } of buttons) {
    expect(red, action).toBe(oneWay);
    expect(name, action).toBeTruthy();
    expect(lines, action).toBeGreaterThan(1);
  }
  const icons = page.locator("[data-action]:has(svg)");
  await expect(icons).toHaveCount(buttons.length);
  expect(await icons.evaluateAll((list) => list.map((e) => e.textContent?.trim()).join(""))).toBe("");
});

test("selects, checkboxes and numbers have the look of gcp-css and a visible name", async ({ page }) => {
  const { at } = await open(page);
  const spot = await at("a", 20, 20);
  await page.mouse.click(spot.x, spot.y);
  const wrong = await page
    .locator("select, input[type=checkbox], input[type=radio]")
    .evaluateAll((list) =>
      (list as HTMLInputElement[])
        .filter(
          (e) =>
            (e.type === "number"
              ? !e.matches('.gcp-css [data-gcp-number][data-gcp-number-pixels="5"]')
              : getComputedStyle(e).appearance !== "none") || !e.labels?.[0]?.textContent?.trim(),
        )
        .map((e) => e.dataset.testid),
    );
  expect(wrong).toEqual([]);
  expect(await page.locator("select").count()).toBeGreaterThan(7);
});

test("every one-way action is undone to identical text", async ({ page }) => {
  const fixtures: Record<string, [string, string]> = {
    toPath: [`<rect id="x" x="1" y="1" width="20" height="30" rx="3" fill="red" class="q"/>`, "x"],
    applyTransform: [
      `<path id="x" transform="translate(9 9) rotate(20)" d="M1 1h20a9 9 0 0 1 3 9" stroke="red" stroke-width="2"/>`,
      "x",
    ],
    ungroup: [
      `<g id="x" fill="red" transform="scale(2)"><rect width="9" height="9"/><circle r="3" fill="blue"/></g>`,
      "x",
    ],
  };
  const two = `<rect id="x" width="30" height="30" fill="red"/><circle id="y" cx="30" cy="30" r="15"/>`;
  Object.assign(fixtures, {
    unite: [two, "x y"],
    subtract: [two, "x y"],
    intersect: [two, "x y"],
    exclude: [two, "x y"],
    offset: [`<path id="x" d="M20 20h30v20z" fill="red"/>`, "x"],
    simplify: [`<path id="x" d="M0 0 L10 0 L20 0 L30 0 L30 30" stroke="red"/>`, "x"],
    flatten: [`<path id="x" d="M0 0 C0 40 40 40 40 0" fill="red"/>`, "x"],
    trim: [`<path id="x" d="M0 9 H80" stroke="red"/>`, "x"],
    releaseCover: [
      `<defs><clipPath id="c"><circle r="9"/></clipPath></defs><rect id="x" width="30" height="30" clip-path="url(#c)"/>`,
      "x",
    ],
  });
  await open(page);
  const oneWay = await page
    .locator("[data-action][data-one-way]")
    .evaluateAll((list) => list.map((e) => (e as HTMLElement).dataset.action));
  // a new one-way action without a fixture fails here
  expect(oneWay.sort()).toEqual(Object.keys(fixtures).sort());
  for (const [id, [markup, target]] of Object.entries(fixtures)) {
    await open(page, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90">${markup}</svg>`);
    const before = await sourceText(page);
    for (const [i, name] of target.split(" ").entries()) {
      await page
        .locator(`.tree-row[data-name$="#${name}"]`)
        .first()
        .click({ modifiers: i > 0 ? ["Shift"] : [] });
    }
    if (id === "trim") {
      await page.getByTestId("setting-to").fill("50");
    }
    await page.getByTestId(`action-${id}`).click();
    expect(await sourceText(page), id).not.toBe(before);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+z");
    expect(await sourceText(page), id).toBe(before);
  }
});

test("copy, cut, paste, duplicate", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { at, canvas } = await open(page);
  const middle = await at("a", 20, 20);
  await page.mouse.click(middle.x, middle.y);
  await page.keyboard.press("ControlOrMeta+c");
  await page.keyboard.press("ControlOrMeta+v");
  await expect(canvas.locator(".area rect")).toHaveCount(2);
  await expect(canvas.locator("#a-2")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+x");
  await expect(canvas.locator("#a-2")).toHaveCount(0);
  await page.mouse.click(middle.x, middle.y);
  await page.keyboard.press("ControlOrMeta+d");
  await expect(canvas.locator("#a-2")).toHaveCount(1);
  expectNoProblems(page);
});

test("group, order, delete with keys", async ({ page }) => {
  const { at, el, canvas } = await open(page);
  const a = await at("a", 20, 20);
  await page.mouse.click(a.x, a.y);
  await page.keyboard.press("ControlOrMeta+]");
  expect(await canvas.locator(".area > svg").evaluate((e) => [...e.children].map((c) => c.id))).toEqual(["g", "a"]);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+g");
  await expect(canvas.locator(".area > svg > g > *")).toHaveCount(2);
  await page.keyboard.press("ControlOrMeta+Shift+g");
  await expect(canvas.locator(".area > svg > *")).toHaveCount(2);
  await page.keyboard.press("Delete");
  await expect(el("a")).toHaveCount(0);
});

test("layers: buttons changing the order are above the list, not in properties", async ({ page }) => {
  const { canvas, at } = await open(page);
  const spot = await at("a", 20, 20);
  await page.mouse.click(spot.x, spot.y);
  await expect(page.getByTestId("tree").locator("[data-action]")).toHaveCount(4);
  await expect(page.getByTestId("properties").getByTestId(/^action-(front|back|forward|backward)$/)).toHaveCount(0);
  const order = () => canvas.locator(".area > svg").evaluate((e) => [...e.children].map((c) => c.id));
  await page.getByTestId("action-front").click();
  expect(await order()).toEqual(["g", "a"]);
  await expect(page.getByTestId("tree-row").first()).toHaveAttribute("data-name", /#a$/);
  await page.getByTestId("action-back").click();
  expect(await order()).toEqual(["a", "g"]);
});

test("layers: covered shape, order by dragging, rename with references, hide and lock are not saved", async ({
  page,
}) => {
  const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="gr"><stop stop-color="#ff0000"/></linearGradient></defs><rect id="under" x="20" y="20" width="20" height="20" fill="url(#gr)"/><rect id="over" x="10" y="10" width="50" height="50" fill="#0000ff"/></svg>`;
  const { canvas, at } = await open(page, text);
  const row = (name: string) => page.locator(`[data-name="${name}"]`);
  await row("rect#under").click();
  await expect(canvas.getByTestId("selected")).toHaveCount(1);

  await row("rect#under").getByTestId("tree-hide").click();
  await row("rect#over").getByTestId("tree-lock").click();
  expect(await sourceText(page)).toBe(text);
  const spot = await at("over", 15, 15);
  await page.mouse.click(spot.x, spot.y);
  await expect(canvas.getByTestId("selected")).toHaveCount(0);
  await row("rect#over").getByTestId("tree-lock").click();

  await row("rect#under").dragTo(row("rect#over"), { targetPosition: { x: 100, y: 3 } });
  expect(await sourceText(page)).toMatch(/id="over".*id="under"/);

  await row("linearGradient#gr").locator(".tree-name").dblclick();
  await page.getByTestId("tree-rename").fill("sun");
  await page.keyboard.press("Enter");
  const renamed = await sourceText(page);
  expect(renamed).toContain('id="sun"');
  expect(renamed).toContain('fill="url(#sun)"');
  expectNoProblems(page);
});

test("opaque elements: select all of them, only transform changes, remove", async ({ page }) => {
  const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path id="p" d="M5 90h50" stroke="red"/><switch id="s1"><rect x="10" y="10" width="20" height="20"/></switch><switch id="s2" transform="rotate(10)"><rect x="50" y="10" width="20" height="20"/></switch></svg>`;
  const { canvas, at } = await open(page, text);
  await page.getByTestId("tree-filter-opaque").click();
  await expect(page.getByTestId("tree-row")).toHaveCount(2);
  await page.getByTestId("tree-select-shown").click();
  await expect(canvas.locator('[data-kind="opaque"]')).toHaveCount(2);
  await expect(canvas.locator('[data-hit="anchor"]')).toHaveCount(0);
  const from = await at("s1", 20, 20);
  await drag(page, from, { x: from.x + 40, y: from.y + 20 });
  const moved = await sourceText(page);
  expect(moved.replace(/ transform="[^"]*"/g, "")).toBe(text.replace(/ transform="[^"]*"/g, ""));
  expect(moved).toMatch(/id="s2" transform="translate\([^)]+\) rotate\(10\)"/);
  expect(gap(await at("s1", 20, 20), { x: from.x + 40, y: from.y + 20 })).toBeLessThan(0.7);
  await page.keyboard.press("Delete");
  await expect(canvas.locator("switch")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await sourceText(page)).toBe(moved);
});

test("new: the page is loaded from the beginning, back returns to the drawing with its last change", async ({
  page,
}) => {
  await openPage(page, "/index.html");
  const first = await sourceText(page);
  const { canvas } = await open(page);
  await page.evaluate(() => ((window as any).sameLoad = true));
  await setSource(page, (text) => text.replace("viewBox", 'id="mine" viewBox'));
  const mine = await sourceText(page);
  await page.getByTestId("file-new").click();
  await expect.poll(() => page.evaluate(() => (window as any).sameLoad)).toBeUndefined();
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
  expect(await sourceText(page)).toBe(first);
  await expect(page.getByTestId("undo")).toBeDisabled();
  await page.goBack();
  await expect(canvas.locator(".area > #mine")).toHaveCount(1);
  expect(await sourceText(page)).toBe(mine);
  expectNoProblems(page);
});

test("open, drop, download, refused files", async ({ page }) => {
  await open(page);
  const input = page.getByTestId("file-input");
  await input.setInputFiles("fixtures/pencil.svg");
  expect(await sourceText(page)).toContain('viewBox="0 0 640 640"');
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("file-download").click()]);
  expect(download.suggestedFilename()).toBe("icon.svg");
  expect(fs.readFileSync((await download.path()) as string, "utf8")).toBe(await sourceText(page));

  const before = await sourceText(page);
  await input.setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await input.setInputFiles({ name: "big.svg", mimeType: "image/svg+xml", buffer: Buffer.alloc(1100000, "x") });
  await input.setInputFiles({ name: "bad.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg><g></svg>") });
  await page.waitForTimeout(50);
  expect(await sourceText(page)).toBe(before);
  await expect(page.locator("popover-toaster")).toContainText("bad.svg can't be opened");

  await page.evaluate(
    (text) => {
      const data = new DataTransfer();
      data.items.add(new File([text], "dropped.svg", { type: "image/svg+xml" }));
      document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
    },
    fs.readFileSync("fixtures/attacks/onclick.svg", "utf8"),
  );
  await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-state", "warning");
  expect(await sourceText(page)).not.toContain("onclick");
});

test("problems: red icon, line in the source, the drawing waits", async ({ page }) => {
  const { el } = await open(page);
  await setSource(page, (text) => text.replace("</g>", ""));
  await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-state", "error");
  // not hidden behind the arrow of tabs which don't fit
  await expect(page.getByTestId("tab-problems")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".right [data-vanilla-tabs-nav]").first()).toBeHidden();
  await expect(el("a")).toBeVisible();
  await page.getByTestId("tab-problems").click();
  await page.getByTestId("problem").first().click();
  await expect(page.locator(".ace_focus")).toHaveCount(1);
});

test("shortcuts: help opened with ?, active tool first, found by keys, typing is safe", async ({ page }) => {
  const { canvas, el } = await open(page);
  await canvas.focus();
  await page.keyboard.press("a");
  await page.keyboard.press("?");
  await expect(page.getByTestId("shortcuts")).toBeVisible();
  await expect(page.getByTestId("shortcuts").locator("section").first()).toHaveClass("active");
  await page.getByTestId("shortcut-filter").fill("group");
  await expect(page.getByTestId("shortcut-action-group")).toBeVisible();
  await expect(page.getByTestId("shortcut-undo")).toBeHidden();
  await page.getByTestId("shortcut-filter").fill("vpr");
  await expect(canvas).toHaveAttribute("data-tool", "node");
  await expect(el("a")).toBeVisible();
});

test("page without a document in the url gets the default one there, a damaged url is not touched", async ({
  page,
}) => {
  await page.goto("/dashboard.html");
  await openPage(page, "/index.html");
  await expect(page).toHaveURL(/index\.html#[\w+$-]{100,}$/);
  await expect(page.getByTestId("undo")).toBeDisabled();
  const text = await sourceText(page);
  const url = page.url();
  // one address in the history of the browser, not two
  await page.goBack();
  await expect(page).toHaveURL(/dashboard/);
  await openPage(page, url);
  expect(await sourceText(page)).toBe(text);
  expect(page.url()).toBe(url);
  await openPage(page, "/index.html#damaged");
  await page.waitForTimeout(400);
  expect(page.url()).toMatch(/#damaged$/);
});

test("the drawing is never sent to the server, an old link is changed to the new form", async ({ page }) => {
  const svg = (id: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path id="${id}" d="M1 1h5v5z"/></svg>`;
  const sent: string[] = [];
  page.on("request", (request) => sent.push(request.url(), request.headers().referer || ""));
  await openPage(page, link(svg("one")));
  await expect(page.getByTestId("canvas").locator(".area #one")).toHaveCount(1);
  expect(sent.length).toBeGreaterThan(20);
  const data = link(svg("one")).split("#")[1].slice(0, 40);
  expect(sent.filter((address) => address.includes(data))).toEqual([]);

  await openPage(page, link(svg("old")).replace("#", "?svg="));
  await expect(page.getByTestId("canvas").locator(".area #old")).toHaveCount(1);
  await expect(page).toHaveURL(/index\.html#[\w+$-]{100,}$/);
  expect(new URL(page.url()).search).toBe("");
  expect(await sourceText(page)).toBe(svg("old"));
  await openPage(page, "/index.html?svg=damaged");
  await page.waitForTimeout(400);
  expect(page.url()).toMatch(/\?svg=damaged$/);
});

test("another link opened in the same tab: the drawing changes, undo brings back the previous one", async ({
  page,
}) => {
  const { canvas } = await open(page);
  const before = await sourceText(page);
  const next = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path id="next" d="M1 1h5v5z"/></svg>`;
  await page.evaluate((address) => location.assign(address), link(next));
  await expect(canvas.locator(".area #next")).toHaveCount(1);
  expect(await sourceText(page)).toBe(next);
  await page.getByTestId("undo").click();
  expect(await sourceText(page)).toBe(before);
  await page.waitForTimeout(400);
  // own changes of the url are not taken for somebody else's
  expect(await sourceText(page)).toBe(before);
  await expect(page.getByTestId("redo")).toBeEnabled();
  await page.evaluate(() => location.assign("#damaged"));
  await expect(page.locator("popover-toaster").getByText("can't be read")).toBeVisible();
  expect(await sourceText(page)).toBe(before);
});

test("whole drawing pasted to the source without removing the old one replaces it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { canvas } = await open(page);
  const before = await sourceText(page);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="448" height="512" viewBox="0 0 448 512"><path id="clip" d="M9 9h300v90z"/></svg>`;
  const paste = async (text: string, key: string) => {
    await page.evaluate((t) => navigator.clipboard.writeText(t), text);
    await page.locator("#source textarea").focus();
    await page.keyboard.press(key);
    await page.keyboard.press("ControlOrMeta+v");
  };
  // after the old one, then in the middle of its tag
  for (const key of ["ControlOrMeta+End", "ControlOrMeta+Home"]) {
    await paste(key.endsWith("End") ? svg : `\n${svg}\n`, key);
    await expect(canvas.locator(".area #clip")).toHaveCount(1);
    await expect(canvas.locator(".area > svg")).toHaveAttribute("viewBox", "0 0 448 512");
    expect((await sourceText(page)).trim()).toBe(svg);
    await expect(page.getByTestId("tab-problems")).toHaveText("Problems");
    await page.locator("popover-toaster").getByText("Undo").last().click();
    expect(await sourceText(page)).toBe(before);
  }
  // a piece which breaks the text is only an error, nothing is replaced
  await paste("<g>", "ControlOrMeta+End");
  await expect(page.getByTestId("tab-problems")).toHaveAttribute("data-state", "error");
  expect(await sourceText(page)).toBe(`${before}<g>`);
});

test("previews: usual sizes and an own one, live, with ids of their own, never in the document", async ({ page }) => {
  const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><defs><linearGradient id="g"><stop stop-color="#ff0000"/></linearGradient></defs><rect id="a" width="50" height="50" fill="url(#g)"/><rect id="b" x="50" width="50" height="50" fill="currentColor"/></svg>`;
  await open(page, text);
  await page.getByTestId("tab-document").click();
  const size = (name: string | number) =>
    page
      .getByTestId(`preview-${name}`)
      .locator("svg")
      .evaluate((e) => {
        const { width, height } = e.getBoundingClientRect();
        return [width, height];
      });
  for (const s of [16, 24, 32, 48]) {
    await expect(page.getByTestId(`preview-${s}`).locator("svg")).toHaveCount(1);
    expect(await size(s)).toEqual([s, s / 2]);
  }
  expect(await size("own")).toEqual([96, 48]);
  const at = async (x: number) => {
    await page.getByTestId("preview-own").scrollIntoViewIfNeeded();
    const box = await page.getByTestId("preview-own").boundingBox();
    return colorAt(page, { x: (box?.x || 0) + x, y: (box?.y || 0) + 20 });
  };
  expect(await at(20)).toBe("255,0,0");
  expect(await at(70)).toBe("31,31,31");
  await page.getByTestId("view-currentColor").fill("#00ff00");
  expect(await at(70)).toBe("0,255,0");

  // edges are seen only under the mouse, there is no checker behind
  const edge = () => page.getByTestId("preview-16").evaluate((e) => getComputedStyle(e).outlineStyle);
  await page.mouse.move(5, 5);
  expect(await edge()).toBe("none");
  await page.getByTestId("group-previews").hover();
  expect(await edge()).toBe("solid");
  await expect(page.getByTestId("preview-16")).toHaveCSS("background-image", "none");

  // 5 pixels for one
  await dragNumber(page, "preview-size", 100, false);
  await expect(page.getByTestId("preview-size")).toHaveValue("116");
  await expect.poll(() => size("own")).toEqual([116, 58]);
  await page.mouse.up();
  expect(await sourceText(page)).toBe(text);
  await expect(page.getByTestId("undo")).toBeDisabled();

  // in the middle of a drag on the canvas, before it is a step of the history
  const { x, y } = await whereIs(page.getByTestId("canvas").locator(".area #a"), 25, 25);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 60, { steps: 4 });
  await expect(page.getByTestId("preview-16").locator("#a")).toHaveAttribute("y", /^[1-9]/);
  await page.mouse.up();
  await page.reload();
  await page.getByTestId("tab-document").click();
  await expect(page.getByTestId("preview-size")).toHaveValue("116");
  await expect(page.getByTestId("preview-own").locator("svg")).toHaveCount(1);
});

test("view settings are remembered and never saved in the document", async ({ page }) => {
  await open(page);
  const before = await sourceText(page);
  await expect(page.getByTestId("group-document")).toBeHidden();
  await page.getByTestId("tab-document").click();
  await expect(page.getByTestId("properties")).toBeHidden();
  await page.getByTestId("view-background").selectOption("dark");
  await page.getByTestId("view-grid").check();
  expect(await sourceText(page)).toBe(before);
  await expect(page.getByTestId("undo")).toBeDisabled();
  await page.reload();
  await expect(page.getByTestId("canvas")).toHaveAttribute("data-background", "dark");
  await page.getByTestId("tab-document").click();
  await page.getByTestId("doc-size-48").click();
  expect(await sourceText(page)).toContain('viewBox="0 0 48 48"');
  await expect(page.getByTestId("undo")).toBeEnabled();
  // a number dragged: one step of the history
  const text = await sourceText(page);
  const box = await page.getByTestId("doc-w").boundingBox();
  const { x, y, width, height } = box as NonNullable<typeof box>;
  const middle = { x: x + width / 2, y: y + height / 2 };
  await drag(page, middle, { x: middle.x + 60, y: middle.y });
  expect(await sourceText(page)).toMatch(/viewBox="0 0 (5|6)\d 48"/);
  await page.getByTestId("undo").click();
  expect(await sourceText(page)).toBe(text);
});
