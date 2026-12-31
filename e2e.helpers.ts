/**
 * Shared by all *.e2e.ts: every page is opened through openPage(), so in every single test
 * a console error, an uncaught exception or a failed request is a failure.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

const problems = new WeakMap<Page, string[]>();

export async function openPage(page: Page, url: string): Promise<void> {
  const list: string[] = [];

  problems.set(page, list);

  // fonts are the only thing coming from outside, tests should not depend on them
  await page.route("https://rsms.me/**", (route) => route.fulfill({ status: 200, contentType: "text/css", body: "" }));

  // the same for the ribbon of github on the dashboard, a test of its own loads the real one
  await page.route("https://cdn.jsdelivr.net/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: "",
      headers: { "access-control-allow-origin": "*" },
    }),
  );

  page.on("pageerror", (error) => list.push(`exception: ${error.message}`));

  page.on("console", (message) => {
    // an empty file has another checksum than the real one
    const isStub = /integrity/.test(message.text()) && message.text().includes("github-ribbon");

    if (message.type() === "error" && !isStub) {
      list.push(`console: ${message.text()}`);
    }
  });

  page.on("response", (response) => {
    if (response.status() >= 400) {
      list.push(`${response.status()} ${response.url()}`);
    }
  });

  // only the hash is different: the browser would not load the page again
  if (
    page.url().split("#")[0] ===
    new URL(url, page.url().startsWith("http") ? page.url() : "http://x").href.split("#")[0]
  ) {
    await page.goto("about:blank");
  }

  await page.goto(url);

  await expect(page.locator("html"), list.join("\n")).toHaveAttribute("data-ready", "true", { timeout: 3000 });
}

export function expectNoProblems(page: Page): void {
  expect(problems.get(page)).toEqual([]);
}

/** The same checks for every case study, called at the beginning of its e2e file. */
export async function smoke(page: Page, slug: string): Promise<void> {
  await openPage(page, `/${slug}.html`);

  expectNoProblems(page);

  await page.getByTestId("header-dashboard").click();

  await expect(page).toHaveURL(/dashboard\.html/);
}

export type Spot = { x: number; y: number };

export const gap = (p: Spot, q: Spot): number => Math.hypot(p.x - q.x, p.y - q.y);

/** Handles are created again with every redraw, so one can disappear between finding and measuring it */
export async function centreOf(target: Locator): Promise<Spot> {
  let box = null;

  for (let i = 0; i < 5 && box === null; i += 1) {
    // two frames: everything waiting for a redraw is drawn
    await target
      .page()
      .evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));

    box = await target.boundingBox();
  }

  if (box === null) {
    throw new Error(`not visible: ${target}`);
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Independent oracle: where on the screen is given point of given element.
 * A tiny marker is put at the same numbers, in the same group, and the browser is asked where it painted it.
 * getScreenCTM() used by the lib under test is not involved.
 */
export async function whereIs(element: Locator, x: number, y: number): Promise<Spot> {
  return element.evaluate(
    (target, [px, py]) => {
      const marker = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      const size = 1e-3;
      marker.setAttribute("x", String(px - size / 2));
      marker.setAttribute("y", String(py - size / 2));
      marker.setAttribute("width", String(size));
      marker.setAttribute("height", String(size));
      marker.setAttribute("transform", target.getAttribute("transform") || "");
      target.after(marker);
      const box = marker.getBoundingClientRect();
      marker.remove();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    },
    [x, y],
  );
}

/** Real mouse: press at one place, move in steps, release at another */
export async function drag(page: Page, from: Spot, to: Spot, keys: string[] = []): Promise<void> {
  await page.mouse.move(from.x, from.y);

  await page.mouse.down();

  for (const key of keys) {
    await page.keyboard.down(key);
  }

  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });

  await page.mouse.move(to.x, to.y, { steps: 3 });

  await page.mouse.up();

  for (const key of keys) {
    await page.keyboard.up(key);
  }
}

/** Changes a number by dragging on its field. The first 3 pixels tell a drag from a click, they don't count */
export async function dragNumber(page: Page, testid: string, by: number, release = true): Promise<void> {
  const field = page.getByTestId(testid);

  await field.scrollIntoViewIfNeeded();

  const { x, y } = await centreOf(field);

  const from = Math.round(x);

  const start = from + Math.sign(by) * 3;

  await page.mouse.move(from, y);

  await page.mouse.down();

  await page.mouse.move(start, y);

  await page.mouse.move(start + by, y, { steps: 6 });

  if (release) {
    await page.mouse.up();
  }
}

type AceElement = HTMLElement & { value: string };

export const sourceText = (page: Page): Promise<string> =>
  page.getByTestId("source").evaluate((element) => (element as AceElement).value);

/** Replaces the text of the source editor the way the user does it: the page is told about the edit */
export async function setSource(page: Page, change: (text: string) => string): Promise<void> {
  const next = change(await sourceText(page));

  await page.getByTestId("source").evaluate((element, text) => {
    (element as AceElement).value = text;
    element.dispatchEvent(new Event("input"));
  }, next);

  // debounce of the source editor
  await page.waitForTimeout(380);
}

/** Color really painted at a place on the screen, as "r,g,b" */
export async function colorAt(page: Page, { x, y }: Spot): Promise<string> {
  const shot = await page.screenshot({
    clip: { x: Math.floor(x), y: Math.floor(y), width: 1, height: 1 },
    scale: "css",
  });

  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d") as CanvasRenderingContext2D;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(",");
  }, shot.toString("base64"));
}

export type CardCheck = {
  /** what should be true */
  title: string;
  /** true: works as it should */
  check: (page: Page, stage: Locator) => Promise<boolean>;
};

/**
 * Tests of an error gallery: the button of the card is pressed and the result is measured. In the fixed mode the check
 * has to pass, in the naive mode the same check has to fail, which proves it is able to see the error.
 */
export function galleryTests(slug: string, checks: Record<string, CardCheck>): void {
  for (const [id, { title, check }] of Object.entries(checks)) {
    for (const mode of ["naive", "fixed"] as const) {
      test(`${id} ${mode}: ${mode === "fixed" ? "" : "NOT "}${title}`, async ({ page }) => {
        await openPage(page, `/${slug}.html`);
        await page.getByTestId(`${mode}-${id}`).click();
        const stage = page.getByTestId(`stage-${id}`);
        await stage.scrollIntoViewIfNeeded();
        const button = stage.getByTestId("do");
        if (await button.count()) {
          await button.click();
        }
        expect(await check(page, stage)).toBe(mode === "fixed");
      });
    }
  }

  test("animations of all cards play", async ({ page }) => {
    await openPage(page, `/${slug}.html`);
    for (const id of Object.keys(checks)) {
      await page.getByTestId(`demo-${id}`).click();
      await expect(page.getByTestId("demo-svg").locator("*")).not.toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("demo-modal")).toHaveCount(0);
    }
    expectNoProblems(page);
  });
}

/** Element inside of the drawing of a card or of the canvas of a tool page */
export const inside = (stage: Locator, selector: string): Locator => stage.locator(`.area ${selector}`);

export const code = async (stage: Locator): Promise<string> =>
  (await stage.getByTestId("code").textContent()) as string;

/** Page of a tool: canvas, text of the file, places on the drawing */
export async function openTool(page: Page, slug: string) {
  await openPage(page, `/${slug}.html`);
  const canvas = page.getByTestId("canvas");
  return {
    canvas,
    el: (id: string) => canvas.locator(`.area #${id}`),
    at: (id: string, x: number, y: number) => whereIs(canvas.locator(`.area #${id}`), x, y),
    file: async () => (await page.getByTestId("file").textContent()) as string,
    row: (name: string) => page.locator(`[data-name="${name}"]`),
    click: async (spot: Spot) => page.mouse.click(spot.x, spot.y),
  };
}

/** How many pixels of two screenshots differ visibly. border: pixels at the edges which don't count */
export async function differentPixels(page: Page, one: Buffer, two: Buffer, border = 0): Promise<number> {
  return page.evaluate(
    async ([a, b, edge]) => {
      const read = async (base64: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        Object.assign(canvas, { width: image.width, height: image.height });
        const context = canvas.getContext("2d") as CanvasRenderingContext2D;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [p, q] = [await read(a), await read(b)];
      let count = 0;
      for (let i = 0; i < p.data.length; i += 4) {
        const x = (i / 4) % p.width;
        const y = Math.floor(i / 4 / p.width);
        const inner = x >= edge && y >= edge && x < p.width - edge && y < p.height - edge;
        if (inner && [0, 1, 2].some((k) => Math.abs(p.data[i + k] - q.data[i + k]) > 60)) {
          count += 1;
        }
      }
      return count;
    },
    [one.toString("base64"), two.toString("base64"), border] as const,
  );
}

/** Filters calculate in another color space, results can be off by one or two */
export const similarColor = (one: string, two: string): boolean => {
  const [a, b] = [one, two].map((c) => c.split(",").map(Number));

  return a.every((n, i) => Math.abs(n - b[i]) <= 6);
};
