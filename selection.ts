/**
 * Page script of selection.html - case study of selection.lib.ts.
 *
 * One small drawing with everything which makes selecting hard: overlapping shapes, a rotated group carrying
 * paint, a group nested in it. The document is hosted like in the editor (document.lib.ts in a shadow root,
 * overlay on top); the page only shows what the controller says: what is selected, on which level,
 * the order of that level, why an action was refused, and the text of the file.
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { mountOverlay } from "./overlay.lib.ts";
import { isObjectTag, mountSelection } from "./selection.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 200 120">
  <rect id="back" x="10" y="10" width="60" height="60" fill="#8ab4f8"/>
  <rect id="front" x="40" y="30" width="60" height="60" fill="#f28b82"/>
  <g id="badge" transform="translate(145,45) rotate(20)" fill="#81c995" stroke="#202124">
    <circle id="dot" cx="0" cy="0" r="18"/>
    <g id="mark">
      <path id="tick" d="M-8 0 L-2 6 L9 -7" fill="none" stroke-width="3"/>
    </g>
  </g>
  <ellipse id="far" cx="40" cy="105" rx="20" ry="8" fill="#fdd663"/>
</svg>`;

boot("selection", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const canvas = byId("sl-canvas");

  const artwork = document.createElement("div");

  artwork.setAttribute("data-testid", "sl-artwork");

  canvas.append(artwork);

  const doc = createDocument(artwork);

  const overlay = mountOverlay(canvas, config.overlay);

  let commits = 0;

  const name = (element: Element): string => element.getAttribute("id") || `<${element.localName}>`;

  function show(): void {
    const selected = selection.selected();

    byId("sl-selected").textContent = selected.length === 0 ? "nothing" : selected.map(name).join(", ");

    const scope = selection.scope();

    const root = doc.root();

    byId("sl-scope").textContent = scope === null || scope === root ? "root" : name(scope);

    byId("sl-order").textContent =
      scope === null
        ? ""
        : [...scope.children]
            .filter((child) => isObjectTag(child.localName))
            .map(name)
            .join(" ");

    byId("sl-commits").textContent = String(commits);

    byId("sl-text").textContent = doc.text();
  }

  const selection = mountSelection(canvas, overlay, {
    root: doc.root,
    shadow: doc.shadow,
    commit: () => {
      commits += 1;

      doc.commit("canvas");
    },
    enabled: () => true,
    clickTolerancePx: config.pointer.clickTolerancePx,
    doubleClickMs: config.pointer.doubleClickMs,
    colors: config.overlay.colors,
    testId: "sl",
    onChange: show,
    onOpen: (element) => {
      canvas.setAttribute("data-opened", name(element));
    },
  });

  const run = (action: () => string): void => {
    byId("sl-message").textContent = action() || "-";

    show();
  };

  byId("sl-all").addEventListener("click", () => selection.selectAll());

  byId("sl-group").addEventListener("click", () => run(selection.group));

  byId("sl-ungroup").addEventListener("click", () => run(selection.ungroup));

  byId("sl-forward").addEventListener("click", () => run(selection.bringForward));

  byId("sl-backward").addEventListener("click", () => run(selection.sendBackward));

  byId("sl-delete").addEventListener("click", () => run(selection.remove));

  byId("sl-leave").addEventListener("click", () => {
    selection.leave();
  });

  function load(text: string): void {
    doc.setText(text, "text");

    selection.sync();

    show();
  }

  byId("sl-reset").addEventListener("click", () => {
    commits = 0;

    byId("sl-message").textContent = "-";

    canvas.removeAttribute("data-opened");

    selection.select([]);

    while (selection.leave()) {
      selection.select([]);
    }

    load(INITIAL);
  });

  byId("sl-opacity").addEventListener("click", () => load(doc.text().replace('<g id="badge"', '<g id="badge" opacity="0.5"')));

  byId("sl-drop").addEventListener("click", () => load(doc.text().replace(/\s*<rect id="front"[^>]*\/>/, "")));

  canvas.addEventListener("pointerdown", () => canvas.focus());

  load(INITIAL);
});
