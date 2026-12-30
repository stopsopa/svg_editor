/**
 * What every page does the same way:
 *   1. renders the shared header from casestudies.ts, so no page is a dead end
 *   2. downloads config.json and only then starts the page
 *   3. when anything of that fails: shows a blocking message instead of a half working page
 *
 * Usage in [tool].ts:
 *   startPage("coords", (config) => { ... });
 */
import { caseStudies } from "./casestudies.ts";
import { loadConfig, type Config } from "./config.ts";
import "./ui/modal.ts";

export function byTestId<T extends Element = HTMLElement>(id: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(`[data-testid="${id}"]`);

  if (element === null) {
    throw new Error(`element data-testid="${id}" doesn't exist`);
  }

  return element;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function showFatal(error: unknown): void {
  console.error(error);

  const box = document.createElement("div");

  box.className = "fatal";

  box.dataset.testid = "fatal";

  box.setAttribute("role", "alert");

  box.textContent = `This page cannot start. ${error instanceof Error ? error.message : String(error)}`;

  document.body.prepend(box);
}

function link(href: string, text: string, testid: string): string {
  return `<a class="gcp-css secondary" href="${href}" data-testid="${testid}">${escapeHtml(text)}</a>`;
}

function renderHeader(slug: string): void {
  const pages = caseStudies.filter((s) => s.kind === "case study" && (s.status === "done" || s.slug === slug));

  const i = pages.findIndex((s) => s.slug === slug);

  const previous = pages[i - 1];

  const next = pages[i + 1];

  const header = document.createElement("header");

  header.className = "page-header gcp-small";

  header.innerHTML = `
    ${link("./dashboard.html", "← dashboard", "header-dashboard")}
    <h1>${escapeHtml(pages[i].title)}</h1>
    ${previous ? link(`./${previous.slug}.html`, `‹ ${previous.title}`, "header-previous") : ""}
    ${next ? link(`./${next.slug}.html`, `${next.title} ›`, "header-next") : ""}
    ${link("./index.html", "editor", "header-editor")}
  `;

  document.body.prepend(header);
}

export async function startPage(slug: string | null, start: (config: Config) => void | Promise<void>): Promise<void> {
  try {
    if (slug !== null) {
      renderHeader(slug);
    }

    const config = await loadConfig();

    await start(config);

    // signal for tests: everything is mounted
    document.documentElement.dataset.ready = "true";
  } catch (error) {
    showFatal(error);
  }
}

export type SelectField = {
  testid: string;
  label: string;
  /** values, or pairs: value and text of an option */
  options: (string | [string, string])[];
  value: string;
  /** data-* used by the panel */
  data?: Record<string, string>;
};

/** Select in the look of gcp-css with its label on the border, small enough for side panels (.compact in common.css) */
export function selectField({ testid, label, options, value, data = {} }: SelectField): string {
  const attributes = Object.entries(data)
    .map(([name, text]) => ` data-${name}="${escapeHtml(text)}"`)
    .join("");

  const list = options
    .map((option) => (typeof option === "string" ? [option, option] : option))
    .map(
      ([v, text]) => `<option value="${escapeHtml(v)}"${v === value ? " selected" : ""}>${escapeHtml(text)}</option>`,
    )
    .join("");

  return `<div class="gcp-css input-wrapper compact"><select id="field-${testid}" data-testid="${testid}"${attributes}>${list}</select><label for="field-${testid}">${escapeHtml(label)}</label></div>`;
}

/** Number in the same look, changed also by dragging left / right on it (gcp-css-number.js has to be on the page) */
export function numberField(testid: string, label: string, data: Record<string, string> = {}): string {
  const attributes = Object.entries(data)
    .map(([name, text]) => ` data-${name}="${escapeHtml(text)}"`)
    .join("");

  return `<div class="gcp-css input-wrapper compact"><input type="number" step="any" id="field-${testid}" placeholder=" " data-gcp-number data-testid="${testid}"${attributes} /><label for="field-${testid}">${escapeHtml(label)}</label></div>`;
}
