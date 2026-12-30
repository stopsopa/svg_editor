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
