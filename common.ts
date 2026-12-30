/**
 * Things every page of the svg editor needs, used by page scripts (index.ts, dashboard.ts, [tool].ts):
 *   - el(): tiny helper for building DOM without innerHTML (project rule: raw markup is never assigned)
 *   - mountHeader(): shared header rendered from the registry in casestudies.ts, so no page is a dead end
 *     (back to dashboard, previous / next case study, link to the main editor)
 *   - showFatal(): blocking message for things which stop the page itself (config cannot be loaded)
 *   - boot(): the common start of a page script: load config first, only then run the page
 *
 * Usage in a page script:
 *
 *   boot("coords", (config) => {
 *     // nothing is mounted and no listener is attached before this function runs
 *   });
 */
import { caseStudies, findBySlug, neighbours } from "./casestudies.ts";
import { loadConfig } from "./config.ts";
import type { Config } from "./config.ts";

type Attributes = Record<string, string>;

/**
 * Creates an element with attributes and children. Strings become text nodes (never parsed as markup).
 */
export function el(tag: string, attributes: Attributes = {}, children: (Node | string)[] = []): HTMLElement {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }

  for (const child of children) {
    node.append(child);
  }

  return node;
}

/**
 * Renders shared header into <header data-testid="page-header"> of the page.
 * slug: slug of the case study from casestudies.ts, or "dashboard" / "index" for the two special pages.
 */
export function mountHeader(slug: string): void {
  const header = document.querySelector('[data-testid="page-header"]');

  if (header === null) {
    throw new Error(`common.ts error: element [data-testid="page-header"] not found on the page of >${slug}<`);
  }

  const entry = findBySlug(slug, caseStudies);

  const specialTitles: Record<string, string> = { dashboard: "SVG editor - dashboard", index: "SVG editor" };

  const title = entry === undefined ? specialTitles[slug] || slug : entry.title;

  const children: (Node | string)[] = [];

  if (slug !== "dashboard") {
    children.push(el("a", { href: "./dashboard.html", "data-testid": "header-dashboard" }, ["← dashboard"]));
  }

  children.push(el("h1", { class: "page-header-title", "data-testid": "header-title" }, [title]));

  children.push(el("span", { class: "page-header-spacer" }));

  if (entry !== undefined) {
    const { previous, next } = neighbours(slug);

    if (previous === undefined) {
      children.push(el("span", { class: "page-header-disabled" }, ["‹ previous"]));
    } else {
      children.push(
        el("a", { href: `./${previous.slug}.html`, "data-testid": "header-previous" }, [`‹ ${previous.title}`]),
      );
    }

    if (next === undefined) {
      children.push(el("span", { class: "page-header-disabled" }, ["next ›"]));
    } else {
      children.push(el("a", { href: `./${next.slug}.html`, "data-testid": "header-next" }, [`${next.title} ›`]));
    }
  }

  if (slug !== "index") {
    children.push(el("a", { href: "./index.html", "data-testid": "header-editor" }, ["open editor"]));
  }

  header.replaceChildren(...children);

  document.title = title;
}

/**
 * Shows blocking message on top of the page. For errors which stop the page itself.
 */
export function showFatal(message: string): void {
  const box = el("div", { class: "fatal", role: "alert", "data-testid": "fatal" }, [message]);

  document.body.prepend(box);
}

/**
 * Common start of every page script: header, then config, then the page.
 * When config cannot be loaded the page is not started and the reason is shown.
 */
export async function boot(slug: string, start: (config: Config) => void | Promise<void>): Promise<void> {
  try {
    mountHeader(slug);

    const config = await loadConfig();

    await start(config);

    document.body.setAttribute("data-ready", "true");
  } catch (error) {
    showFatal(error instanceof Error ? error.message : String(error));

    document.body.setAttribute("data-ready", "error");

    throw error;
  }
}
