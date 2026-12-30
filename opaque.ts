/**
 * Page script of opaque.html - case study of opaque.lib.ts (PLAN.md section 4.16).
 *
 * A drawing with one element of every kind the editor has no tool for is hosted like in the editor:
 * document.lib.ts (so it went through the sanitiser), selection, the transform box and the Layers panel
 * with its chips of kinds. The page shows the class of what is selected and the text of the file, so it
 * can be seen that nothing but a transform attribute ever changes.
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { createHistory } from "./history.lib.ts";
import { classify, freeze, kindOf, opaqueNote } from "./opaque.lib.ts";
import { mountOverlay } from "./overlay.lib.ts";
import { describeRemoved } from "./sanitize.lib.ts";
import { mountSelection } from "./selection.lib.ts";
import { mountTransform } from "./transform.lib.ts";
import type { Transform } from "./transform.lib.ts";
import { mountTree } from "./tree.lib.ts";
import type { Tree } from "./tree.lib.ts";

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 200 120">
  <defs>
    <symbol id="star" viewBox="0 0 10 10"><path d="M5 0 L6.5 3.5 L10 4 L7.5 6.5 L8 10 L5 8 L2 10 L2.5 6.5 L0 4 L3.5 3.5 Z" fill="#fbbc04"/></symbol>
  </defs>
  <rect id="plain" x="10" y="10" width="30" height="20" fill="#8ab4f8"/>
  <image id="photo" x="60" y="10" width="30" height="20" preserveAspectRatio="none" href="${PIXEL}"/>
  <use id="stamp" href="#star" x="110" y="10" width="20" height="20" transform="rotate(10 120 20)"/>
  <text id="label" x="10" y="62" font-size="12" font-family="sans-serif">Hel<tspan dy="-4" fill="#d93025">lo</tspan></text>
  <switch id="choice"><rect x="60" y="50" width="24" height="14" fill="#81c995"/></switch>
  <rect id="pulse" x="110" y="50" width="20" height="14" fill="#f28b82"><animate attributeName="x" values="110;160;110" dur="1s" repeatCount="indefinite"/></rect>
  <g id="hollow"/>
  <blob id="unknown" x="150" y="80"/>
</svg>`;

boot("opaque", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const canvas = byId("op-canvas");

  const artwork = document.createElement("div");

  artwork.setAttribute("data-testid", "op-artwork");

  canvas.append(artwork);

  const doc = createDocument(artwork);

  const overlay = mountOverlay(canvas, config.overlay);

  const history = createHistory(config.history);

  let box: Transform | null = null;

  let tree: Tree | null = null;

  const name = (element: Element): string => element.getAttribute("id") || `<${element.localName}>`;

  function show(): void {
    const selected = selection.selected();

    byId("op-selected").textContent = selected.length === 0 ? "nothing" : selected.map(name).join(", ");

    byId("op-class").textContent = selected.length === 0 ? "-" : selected.map((element) => classify(element.localName)).join(", ");

    byId("op-about").textContent = selected.length === 1 && classify(selected[0].localName) === "opaque" ? opaqueNote(selected[0].localName) : "-";

    byId("op-commits").textContent = String(history.size() - 1);

    (byId("op-undo") as HTMLButtonElement).disabled = !history.canUndo();

    byId("op-text").textContent = doc.text();

    if (tree !== null) {
      tree.render();
    }
  }

  doc.subscribe((change) => {
    // animations are held still on the canvas, whatever the tree was changed to
    freeze(doc.shadow());

    if (change.origin === "canvas") {
      history.record(change.text);
    }

    if (change.removed.length > 0) {
      byId("op-removed").textContent = describeRemoved(change.removed).join("; ");
    }
  });

  const commit = (): void => {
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
    testId: "op-sel",
    onChange: show,
    yields: (event) => box !== null && box.grabs({ x: event.clientX, y: event.clientY }),
    locked: (element) => tree !== null && tree.isLocked(element),
    sealed: (element) => classify(element.localName) === "opaque",
  });

  box = mountTransform(canvas, overlay, {
    selected: () => selection.selected(),
    select: (elements) => selection.select(elements),
    pick: (client) => selection.pickAt(client),
    corners: (element) => selection.corners(element),
    commit,
    enabled: () => true,
    clickTolerancePx: config.pointer.clickTolerancePx,
    hitTolerancePx: config.overlay.hitTolerancePx,
    snapAngleDeg: config.snap.angleDeg,
    precision: config.precision,
    testId: "op-box",
  });

  const transform = box;

  tree = mountTree(byId("op-panel"), {
    root: doc.root,
    shadow: doc.shadow,
    commit,
    selected: () => selection.selected(),
    select: (elements) => selection.reveal(elements as SVGGraphicsElement[]),
    order: "fileOrder",
    testId: "op",
    kinds: { names: ["shapes", "text", "opaque"], of: (tag) => kindOf(tag), sealed: (element) => classify(element.localName) === "opaque" },
  });

  byId("op-nudge").addEventListener("click", () => transform.nudge(10, 0));

  byId("op-remove").addEventListener("click", () => {
    selection.remove();
  });

  byId("op-undo").addEventListener("click", () => {
    const text = history.undo();

    if (text !== null) {
      doc.setText(text, "history");

      selection.sync();
    }

    show();
  });

  canvas.addEventListener("pointerdown", () => canvas.focus());

  doc.setText(INITIAL, "url");

  history.reset(doc.text());

  show();
});
