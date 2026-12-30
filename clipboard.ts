/**
 * Page script of clipboard.html - case study of clipboard.lib.ts.
 *
 * A drawing with a gradient-filled square, a circle and a group is hosted like in the editor
 * (document.lib.ts, selection). mountClipboard() listens to the clipboard events of the page;
 * pasted text goes through the sanitiser. The page shows what a copy would put on the clipboard.
 */
import { mountClipboard } from "./clipboard.lib.ts";
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { mountOverlay } from "./overlay.lib.ts";
import { sanitizeSvg } from "./sanitize.lib.ts";
import { mountSelection } from "./selection.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 200 120">
  <defs>
    <linearGradient id="base"><stop offset="0" stop-color="#8ab4f8"/><stop offset="1" stop-color="#1a73e8"/></linearGradient>
    <linearGradient id="sky" href="#base" gradientTransform="rotate(90)"/>
  </defs>
  <rect id="card" x="10" y="10" width="40" height="30" fill="url(#sky)"/>
  <circle id="dot" cx="80" cy="25" r="12" fill="#fdd663"/>
  <g id="pair" transform="translate(110,10)">
    <rect id="left" width="12" height="30" fill="#81c995"/>
    <rect id="right" x="16" width="12" height="30" fill="#f28b82"/>
  </g>
</svg>`;

const EMPTY = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 200 120"></svg>';

boot("clipboard", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const canvas = byId("cb-canvas");

  const artwork = document.createElement("div");

  artwork.setAttribute("data-testid", "cb-artwork");

  canvas.append(artwork);

  const doc = createDocument(artwork);

  const overlay = mountOverlay(canvas, config.overlay);

  let commits = 0;

  const name = (element: Element): string => element.getAttribute("id") || `<${element.localName}>`;

  function show(): void {
    const selected = selection.selected();

    byId("cb-selected").textContent = selected.length === 0 ? "nothing" : selected.map(name).join(", ");

    byId("cb-copy").textContent = clipboard.text();

    byId("cb-commits").textContent = String(commits);

    byId("cb-text").textContent = doc.text();
  }

  const commit = (): void => {
    commits += 1;

    doc.commit("canvas");

    show();
  };

  const selection = mountSelection(canvas, overlay, {
    root: doc.root,
    shadow: doc.shadow,
    commit,
    enabled: () => true,
    clickTolerancePx: config.pointer.clickTolerancePx,
    doubleClickMs: config.pointer.doubleClickMs,
    colors: config.overlay.colors,
    testId: "cb-sel",
    onChange: () => show(),
  });

  const clipboard = mountClipboard({
    selected: () => selection.selected(),
    select: (elements) => selection.select(elements),
    root: doc.root,
    scope: () => selection.scope(),
    // what comes from the clipboard is cleaned like a file
    clean: (text) => sanitizeSvg(text).root,
    commit,
    enabled: () => true,
    offset: config.nudge.big,
    precision: config.precision,
  });

  byId("cb-duplicate").addEventListener("click", () => clipboard.duplicate());

  byId("cb-paste-loose").addEventListener("click", () => clipboard.paste('<circle id="dot" cx="30" cy="80" r="8" fill="#202124"/>'));

  byId("cb-paste-hostile").addEventListener("click", () => clipboard.paste('<rect id="gift" x="60" y="70" width="20" height="20" fill="tomato" onclick="alert(1)"/><script>alert(2)</script>'));

  function load(text: string): void {
    commits = 0;

    selection.select([]);

    doc.setText(text, "url");

    selection.sync();

    show();
  }

  byId("cb-empty").addEventListener("click", () => load(EMPTY));

  byId("cb-reset").addEventListener("click", () => load(INITIAL));

  byId("cb-form").addEventListener("submit", (event) => event.preventDefault());

  canvas.addEventListener("pointerdown", () => canvas.focus());

  load(INITIAL);
});
