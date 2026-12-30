/**
 * E2E of document.lib.ts, history.lib.ts and urlstate.lib.ts on document.html.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test document.e2e.ts
 */
import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import LZString from "lz-string";
import { expectNoProblems, openPage, setSource, smoke, sourceText } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "document"));

const rect = (page: Page) => page.getByTestId("playground").locator("rect");

test("edit of the source keeps elements, their identity and touches only what differs", async ({ page }) => {
  await openPage(page, "/document.html");
  const handle = await rect(page).elementHandle();
  await setSource(page, (text) => text.replace("#fbbc04", "#00ff00"));
  await expect(rect(page)).toHaveAttribute("fill", "#00ff00");
  expect(await handle?.evaluate((e) => e.isConnected)).toBe(true);
  await expect(page.getByTestId("counters")).toHaveText("elements: 4 kept, 0 new, 0 gone");
  await setSource(page, (text) => text.replace("</g>", '<ellipse rx="1" ry="2"/></g>'));
  await expect(page.getByTestId("counters")).toHaveText("elements: 4 kept, 1 new, 0 gone");
  expect(await handle?.evaluate((e) => e.isConnected)).toBe(true);
  expectNoProblems(page);
});

test("change on the canvas goes to the source, undo and redo restore both", async ({ page }) => {
  await openPage(page, "/document.html");
  const before = await sourceText(page);
  await page.getByTestId("recolor").click();
  await expect(rect(page)).toHaveAttribute("fill", "#d93025");
  const after = await sourceText(page);
  expect(after).toBe(before.replace("#fbbc04", "#d93025"));
  await page.getByTestId("undo").click();
  expect(await sourceText(page)).toBe(before);
  await expect(rect(page)).toHaveAttribute("fill", "#fbbc04");
  await page.getByTestId("redo").click();
  expect(await sourceText(page)).toBe(after);
});

test("broken source: the drawing waits, the error has a position", async ({ page }) => {
  await openPage(page, "/document.html");
  await setSource(page, (text) => text.replace("</g>", ""));
  await expect(page.getByTestId("problem")).toContainText("mismatch");
  await expect(page.locator(".ace_gutter-cell.ace_error")).toHaveCount(1);
  await expect(rect(page)).toBeVisible();
  await setSource(page, (text) => text.replace("</svg>", "</g></svg>"));
  await expect(page.getByTestId("problem")).toHaveCount(0);
});

test("the url is always a copy of the document", async ({ page }) => {
  await openPage(page, "/document.html");
  await page.getByTestId("recolor").click();
  await expect(page).toHaveURL(/svg=/);
  const url = page.url();
  const text = await sourceText(page);
  expect(LZString.decompressFromEncodedURIComponent(new URL(url).searchParams.get("svg") as string)).toBe(text);
  await openPage(page, url);
  expect(await sourceText(page)).toBe(text);
  await expect(rect(page)).toHaveAttribute("fill", "#d93025");
});

test("a dangerous link is cleaned", async ({ page }) => {
  const text = fs.readFileSync("fixtures/attacks/onclick.svg", "utf8");
  await openPage(page, `/document.html?svg=${LZString.compressToEncodedURIComponent(text)}`);
  await expect(page.getByTestId("problem")).toContainText("onclick");
  expect(await sourceText(page)).not.toContain("onclick");
});

test("xlink:href still works after morphing", async ({ page }) => {
  await openPage(page, "/document.html");
  const text = fs.readFileSync("fixtures/opaque/use.svg", "utf8");
  await setSource(page, () => text);
  const use = page.getByTestId("playground").locator("use");
  await expect(use).toHaveCount(1);
  expect(await use.evaluate((e: SVGUseElement) => e.getBBox().width)).toBeGreaterThan(1);
});

test("round trip: every fixture looks exactly the same after the whole way", async ({ page }) => {
  const files = ["", "opaque/"].flatMap((d) =>
    fs
      .readdirSync(`fixtures/${d}`)
      .filter((f) => f.endsWith(".svg") && f !== "animated.svg")
      .map((f) => `fixtures/${d}${f}`),
  );
  await openPage(page, "/document.html");
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    await setSource(page, () => text);
    await page.waitForTimeout(20);
    const shots = [];
    for (const which of ["original", "processed"]) {
      await page.evaluate(
        ([markup, kind]) => {
          document.querySelector("#compare")?.remove();
          const box = document.createElement("div");
          box.id = "compare";
          box.dataset.testid = "compare";
          box.style.cssText =
            "position: fixed; inset: 0 auto auto 0; width: 300px; height: 300px; background: #fff; z-index: 99";
          document.body.append(box);
          const root = box.attachShadow({ mode: "open" });
          const live = document
            .querySelector('[data-testid="playground"]')
            ?.shadowRoot?.querySelector("svg") as Element;
          const source = kind === "original" ? markup : new XMLSerializer().serializeToString(live);
          root.append(
            document.importNode(new DOMParser().parseFromString(source, "image/svg+xml").documentElement, true),
          );
        },
        [text, which] as const,
      );
      shots.push(await page.getByTestId("compare").screenshot());
    }
    expect(shots[0].equals(shots[1]), file).toBe(true);
  }
});

for (const mode of ["naive", "fixed"] as const) {
  const works = mode === "fixed";

  const card = async (page: Page, id: string) => {
    await openPage(page, "/document.html");
    await page.getByTestId(`${mode}-${id}`).click();
    return page.getByTestId(`stage-${id}`);
  };

  test(`D1 ${mode}: selection is ${works ? "kept" : "lost"}`, async ({ page }) => {
    const stage = await card(page, "D1");
    await stage.getByTestId("text").fill((await stage.getByTestId("text").inputValue()).replace("#fbbc04", "#000"));
    await expect(stage.getByTestId("status")).toHaveText(`selection: ${works ? "kept" : "lost"}`);
  });

  test(`D2 ${mode}: broken text ${works ? "changes nothing" : "wipes the drawing"}`, async ({ page }) => {
    const stage = await card(page, "D2");
    await stage.getByTestId("text").fill((await stage.getByTestId("text").inputValue()).replace("</svg>", ""));
    await expect(stage.locator("svg rect")).toHaveCount(works ? 1 : 0);
  });

  test(`D3 ${mode}: cursor ${works ? "stays" : "jumps"}`, async ({ page }) => {
    const stage = await card(page, "D3");
    const area = stage.getByTestId("text");
    await area.evaluate((e: HTMLTextAreaElement) => {
      e.focus();
      e.setSelectionRange(e.value.indexOf('x="5"') + 4, e.value.indexOf('x="5"') + 4);
    });
    await page.keyboard.type("77");
    expect((await area.inputValue()).includes('x="577"')).toBe(works);
  });
}
