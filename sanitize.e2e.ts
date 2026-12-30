/**
 * E2E of sanitize.lib.ts: every file from fixtures/attacks is opened, nothing may run, nothing may be loaded from
 * outside. Every file from fixtures and fixtures/opaque has to come through untouched.
 *
 * Run only this file (add HEADLESS=true in front to run without a window):
 *   ./node_modules/.bin/playwright test sanitize.e2e.ts
 */
import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { expectNoProblems, openPage, smoke } from "./e2e.helpers.ts";

test("smoke", ({ page }) => smoke(page, "sanitize"));

const attacks = fs.readdirSync("fixtures/attacks");

/** what must not be in the document */
const DANGEROUS =
  /<script|\son\w+=|javascript:|java(\s|&#\w+;)+script|foreignObject|evil\.example|@import|attributeName="(href|onclick)"/i;

const render = (page: Page, text: string, raw: boolean): Promise<string> =>
  page.evaluate(([t, r]) => (window as any).render(t, r), [text, raw] as const);

async function watch(page: Page) {
  const seen: string[] = [];
  page.on("dialog", (dialog) => {
    seen.push("dialog");
    dialog.dismiss();
  });
  page.on("request", (request) => {
    if (request.url().includes("evil.example")) {
      seen.push(request.url());
    }
  });
  await openPage(page, "/sanitize.html");
  return {
    seen,
    hacked: async () => {
      // things which need a click or some time
      await page.getByTestId("output").click({ position: { x: 60, y: 30 } });
      await page.waitForTimeout(80);
      return page.evaluate(() => "hacked" in window);
    },
  };
}

for (const file of attacks) {
  const text = fs.readFileSync(`fixtures/attacks/${file}`, "utf8");

  test(`attack ${file}: removed, reported, harmless`, async ({ page }) => {
    const { seen, hacked } = await watch(page);
    const left = await render(page, text, false);
    expect(left).not.toMatch(DANGEROUS);
    expect(left).toContain('d="M1 1h9"'); // the drawing itself stays
    expect(await hacked()).toBe(false);
    expect(seen).toEqual([]);
    const { removed } = await page.evaluate((t) => (window as any).clean(t), text);
    // text from an entity is only a text
    expect(removed.length > 0).toBe(file !== "entity.svg");
  });
}

test("proof that the check sees the danger: without cleaning it is on the page, CSP is the second defence", async ({
  page,
}) => {
  const { hacked } = await watch(page);
  for (const file of attacks.filter((f) => f !== "entity.svg")) {
    expect(await render(page, fs.readFileSync(`fixtures/attacks/${file}`, "utf8"), true), file).toMatch(DANGEROUS);
    expect(await hacked(), file).toBe(false);
  }
});

const harmless = [
  ...fs
    .readdirSync("fixtures")
    .filter((f) => f.endsWith(".svg"))
    .map((f) => `fixtures/${f}`),
  ...fs.readdirSync("fixtures/opaque").map((f) => `fixtures/opaque/${f}`),
];

for (const file of harmless) {
  test(`${file} is not changed`, async ({ page }) => {
    await openPage(page, "/sanitize.html");
    const text = fs.readFileSync(file, "utf8").trim();
    const result = await page.evaluate((t) => {
      const original = new XMLSerializer().serializeToString(new DOMParser().parseFromString(t, "image/svg+xml"));
      return { ...(window as any).clean(t), original };
    }, text);
    expect(result.removed).toEqual([]);
    expect(result.text).toBe(result.original);
    expectNoProblems(page);
  });
}

test("fragments without namespaces, errors, other documents", async ({ page }) => {
  await openPage(page, "/sanitize.html");
  const clean = (text: string) => page.evaluate((t) => (window as any).clean(t), text);
  expect((await clean(`<svg viewBox="0 0 1 1"><use xlink:href="#a"/></svg>`)).text).toContain("xmlns:xlink");
  expect((await clean("")).error.message).toContain("empty");
  expect((await clean("<html/>")).error.message).toContain("<html>");
  const broken = (await clean(`<svg xmlns="http://www.w3.org/2000/svg">\n<g>\n</svg>`)).error;
  expect(broken.line).toBe(3);
  const inkscape = await clean(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"><g inkscape:label="a"/></svg>`,
  );
  expect(inkscape.text).not.toContain("label");
});

test("naive card shows the danger, fixed doesn't", async ({ page }) => {
  await openPage(page, "/sanitize.html");
  for (const id of ["S1", "S2", "S3", "S4", "S5", "S6"]) {
    const text = page.getByTestId(`stage-${id}`).getByTestId("text");
    await expect(text.locator("mark")).toHaveCount(1);
    await page.getByTestId(`fixed-${id}`).click();
    expect((await text.textContent())?.split("removed:")[0]).not.toMatch(/steal|evil|iframe/);
  }
});
