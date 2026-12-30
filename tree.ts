/**
 * Page script of tree.html - case study of tree.lib.ts (PLAN.md section 4.10).
 *
 * A drawing with the things which cannot be reached on the canvas (a covered shape, an empty group, a path
 * without paint, a gradient) is hosted like in the editor: document.lib.ts in a shadow root, overlay with the
 * selection of selection.lib.ts on top. The Layers panel next to it is the component the editor shows.
 * Selecting works both ways between the two; the page only shows what they say.
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { drawOutline, mountOverlay } from "./overlay.lib.ts";
import { mountSelection } from "./selection.lib.ts";
import { mountTree } from "./tree.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 160 100">
  <defs>
    <linearGradient id="sky"><stop offset="0" stop-color="#8ab4f8"/><stop offset="1" stop-color="#1a73e8"/></linearGradient>
  </defs>
  <rect id="covered" x="20" y="20" width="40" height="40" fill="#f28b82"/>
  <rect id="cover" x="10" y="10" width="60" height="60" fill="url(#sky)"/>
  <g id="pair">
    <circle id="left" cx="100" cy="40" r="15" fill="#81c995"/>
    <circle id="right" cx="120" cy="40" r="15" fill="#fdd663"/>
  </g>
  <g id="empty"/>
  <path d="M90 80 L150 80" fill="none"/>
</svg>`;

boot("tree", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const canvas = byId("tr-canvas");

  const artwork = document.createElement("div");

  artwork.setAttribute("data-testid", "tr-artwork");

  canvas.append(artwork);

  const doc = createDocument(artwork);

  const overlay = mountOverlay(canvas, config.overlay);

  let commits = 0;

  let hovered: Element | null = null;

  const name = (element: Element): string => element.getAttribute("id") || `<${element.localName}>`;

  function show(): void {
    const selected = selection.selected();

    byId("tr-selected").textContent = selected.length === 0 ? "nothing" : selected.map(name).join(", ");

    byId("tr-commits").textContent = String(commits);

    byId("tr-text").textContent = doc.text();

    tree.render();
  }

  const commit = (): void => {
    commits += 1;

    doc.commit("canvas");

    selection.sync();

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
    testId: "tr",
    onChange: () => show(),
    locked: (element) => tree.isLocked(element),
  });

  const tree = mountTree(byId("tr-panel"), {
    root: doc.root,
    shadow: doc.shadow,
    commit,
    selected: () => selection.selected(),
    select: (elements) => selection.reveal(elements as SVGGraphicsElement[]),
    order: config.tree.order === "fileOrder" ? "fileOrder" : "topFirst",
    onHover: (element) => {
      hovered = element;

      overlay.redraw();
    },
    onRefuse: (reason) => {
      byId("tr-message").textContent = reason;
    },
    testId: "tr",
  });

  // the row under the mouse is marked on the canvas
  overlay.layer("guides", (group, context) => {
    if (hovered !== null && hovered.isConnected) {
      const corners = selection.corners(hovered as SVGGraphicsElement);

      if (corners.length > 0) {
        drawOutline(group, context, corners, { color: config.overlay.colors.guide, dashed: true, testId: "tr-hover" });
      }
    }
  });

  byId("tr-add").addEventListener("click", () => {
    doc.setText(doc.text().replace("</svg>", '  <rect id="added" x="130" y="70" width="20" height="20" fill="#202124"/>\n</svg>'), "text");

    selection.sync();

    show();
  });

  canvas.addEventListener("pointerdown", () => canvas.focus());

  doc.setText(INITIAL, "url");

  show();
});
