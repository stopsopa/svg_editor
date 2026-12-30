/**
 * Shared pieces of e2e tests (playwright). Not a test itself.
 *
 * openPage() is the common start of every [tool].e2e.ts - the same smoke checks for every page
 * (PLAN.md section 9, "How the work proceeds"):
 *   - page loads and its script finished starting (body[data-ready="true"])
 *   - no console errors, no uncaught exceptions
 *   - no failed request to our own server
 *   - shared header is rendered and links back to the dashboard
 */
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

export type Problems = { console: string[]; requests: string[] };

/**
 * Starts collecting problems of the page. Call before page.goto().
 * allowConsole: console errors which are expected on that page (e.g. the CSP check of the smoke page).
 */
export function watchProblems(page: Page, allowConsole: RegExp[] = []): Problems {
  const problems: Problems = { console: [], requests: [] };

  page.on("console", (message) => {
    if (message.type() === "error") {
      const text = message.text();

      if (!allowConsole.some((pattern) => pattern.test(text))) {
        problems.console.push(text);
      }
    }
  });

  page.on("pageerror", (error) => {
    problems.console.push(`pageerror: ${error.message}`);
  });

  page.on("requestfailed", (request) => {
    // only our own server counts: fonts from the outside world may be unreachable (offline work)
    // a request cut off because the page navigated away while it was loading is not a failure of the page
    const reason = request.failure()?.errorText || "";

    if (new URL(request.url()).hostname === "localhost" && !reason.includes("ERR_ABORTED")) {
      problems.requests.push(`${request.url()} ${reason}`);
    }
  });

  page.on("response", (response) => {
    if (response.status() >= 400 && new URL(response.url()).hostname === "localhost") {
      problems.requests.push(`${response.url()} ${response.status()}`);
    }
  });

  return problems;
}

/**
 * Opens a page and runs the common smoke checks. Returns collected problems for later assertions.
 */
export async function openPage(page: Page, url: string, allowConsole: RegExp[] = []): Promise<Problems> {
  const problems = watchProblems(page, allowConsole);

  await page.goto(url);

  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");

  await expect(page.getByTestId("header-title")).not.toBeEmpty();

  expectNoProblems(problems);

  return problems;
}

export function expectNoProblems(problems: Problems): void {
  expect(problems.console, "console errors").toEqual([]);

  expect(problems.requests, "failed requests").toEqual([]);
}

// ---- the main editor (index.html): what the flows through the whole editor share ------------------------

/**
 * The text of the source pane of the editor.
 */
export async function editorText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const element = document.getElementById("source") as HTMLElement & { ready: Promise<{ component: { value: string } }> };

    const ready = await element.ready;

    return ready.component.value;
  });
}

/**
 * Replaces the whole text of the source pane the way a user does (select all, type) and fits the
 * drawing into the canvas, so that its objects are big enough to work on.
 */
export async function editorOpen(page: Page, text: string): Promise<void> {
  const applied = Number(await page.getByTestId("canvas").getAttribute("data-applied"));

  await page.locator("#source .ace_content").click();

  await page.keyboard.press("ControlOrMeta+A");

  await page.keyboard.insertText(text);

  await expect(page.getByTestId("canvas")).toHaveAttribute("data-applied", String(applied + 1));

  await page.getByTestId("zoom-fit").click();
}

/**
 * A point given in the units of an element of the drawing of the editor, in the window.
 */
export async function editorPoint(page: Page, selector: string, local: { x: number; y: number }): Promise<{ x: number; y: number }> {
  return page.getByTestId("artwork").evaluate(
    (host, [css, point]) => {
      const element = (host.shadowRoot as ShadowRoot).querySelector(css as string) as SVGGraphicsElement;

      const matrix = element.getScreenCTM() as DOMMatrix;

      const at = point as { x: number; y: number };

      return { x: at.x * matrix.a + at.y * matrix.c + matrix.e, y: at.x * matrix.b + at.y * matrix.d + matrix.f };
    },
    [selector, local] as [string, { x: number; y: number }],
  );
}

/**
 * Draws two svg texts as images, the way a saved file is shown anywhere, and counts the pixels in which
 * they differ. size: the canvas both are drawn into.
 */
export async function pixelDifference(page: Page, first: string, second: string, size: { width: number; height: number }): Promise<{ different: number; painted: number }> {
  return page.evaluate(
    async ([a, b, box]) => {
      const draw = async (svg: string): Promise<Uint8ClampedArray> => {
        const image = new Image();

        const loaded = new Promise((resolve, reject) => {
          image.onload = resolve;

          image.onerror = () => reject(new Error("the svg could not be drawn as an image"));
        });

        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

        await loaded;

        const canvas = document.createElement("canvas");

        canvas.width = (box as { width: number }).width;

        canvas.height = (box as { height: number }).height;

        const context = canvas.getContext("2d") as CanvasRenderingContext2D;

        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      };

      const one = await draw(a as string);

      const two = await draw(b as string);

      let different = 0;

      let painted = 0;

      for (let index = 0; index < one.length; index += 4) {
        if (one[index + 3] > 0) {
          painted += 1;
        }

        if (one[index] !== two[index] || one[index + 1] !== two[index + 1] || one[index + 2] !== two[index + 2] || one[index + 3] !== two[index + 3]) {
          different += 1;
        }
      }

      return { different, painted };
    },
    [first, second, size] as [string, string, { width: number; height: number }],
  );
}
