/**
 * Page script of transform.html - case study of transform.lib.ts.
 *
 * A drawing with an object inside of a rotated and scaled group and an object with a transform of its own
 * is hosted like in the editor. Selection (selection.lib.ts) and the transform box work together the way
 * they do in the editor: a press on a handle belongs to the transform, a click selects, a drag moves.
 * Arrows and Esc go through the shortcuts registry.
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { precisionOf, screenMatrix } from "./coords.lib.ts";
import { createDocument } from "./document.lib.ts";
import { mountOverlay } from "./overlay.lib.ts";
import { mountSelection } from "./selection.lib.ts";
import { createShortcuts, detectPlatform, mountShortcuts } from "./shortcuts.lib.ts";
import { applyToCoordinates, mountTransform } from "./transform.lib.ts";
import type { Transform } from "./transform.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 200 120">
  <rect id="plain" x="10" y="10" width="30" height="20" fill="#8ab4f8"/>
  <rect id="second" x="50" y="10" width="20" height="20" fill="#f28b82"/>
  <g id="tilted" transform="translate(120,20) rotate(30) scale(1.5)">
    <rect id="inner" x="0" y="0" width="20" height="20" fill="#fdd663"/>
  </g>
  <rect id="turned" x="20" y="60" width="30" height="20" fill="#81c995" transform="rotate(20 35 70)"/>
  <path id="shape" d="M80 70 h30 v20 l-10 10 z" fill="none" stroke="#202124" stroke-width="2" transform="translate(10,0) scale(1.5)"/>
  <path id="arcs" d="M150 80 A10 10 0 0 1 170 80" fill="none" stroke="#202124" transform="translate(0,5)"/>
</svg>`;

boot("transform", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const canvas = byId("tf-canvas");

  const artwork = document.createElement("div");

  artwork.setAttribute("data-testid", "tf-artwork");

  canvas.append(artwork);

  const doc = createDocument(artwork);

  const overlay = mountOverlay(canvas, config.overlay);

  let commits = 0;

  let transform: Transform | null = null;

  const name = (element: Element): string => element.getAttribute("id") || `<${element.localName}>`;

  function show(): void {
    const selected = selection.selected();

    byId("tf-selected").textContent = selected.length === 0 ? "nothing" : selected.map(name).join(", ");

    byId("tf-transform").textContent = selected.map((element) => element.getAttribute("transform") || "(none)").join(" | ");

    byId("tf-commits").textContent = String(commits);

    byId("tf-text").textContent = doc.text();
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
    testId: "tf-sel",
    onChange: show,
    yields: (event) => transform !== null && transform.grabs({ x: event.clientX, y: event.clientY }),
  });

  transform = mountTransform(canvas, overlay, {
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
    testId: "tf",
    onChange: show,
  });

  const box = transform;

  // ---- keys through the registry: arrows nudge, Esc gives a drag back -----------------------------------
  const shortcuts = createShortcuts({ bindings: config.shortcuts, platform: detectPlatform(navigator.platform) });

  const directions: Record<string, [number, number]> = { Left: [-1, 0], Right: [1, 0], Up: [0, -1], Down: [0, 1] };

  for (const [direction, [dx, dy]] of Object.entries(directions)) {
    shortcuts.register(`nudge${direction}`, () => box.nudge(dx * config.nudge.small, dy * config.nudge.small));

    shortcuts.register(`nudgeBig${direction}`, () => box.nudge(dx * config.nudge.big, dy * config.nudge.big));
  }

  shortcuts.register("stepBack", () => box.cancel());

  mountShortcuts(window, shortcuts, { canvas, tool: () => "select" });

  byId("tf-flip-h").addEventListener("click", () => box.flip("horizontal"));

  byId("tf-flip-v").addEventListener("click", () => box.flip("vertical"));

  byId("tf-all").addEventListener("click", () => selection.selectAll());

  byId("tf-apply").addEventListener("click", () => {
    const selected = selection.selected();

    let reason = selected.length === 0 ? "nothing is selected" : "";

    for (const element of selected) {
      const matrix = screenMatrix(element.parentElement as unknown as SVGGraphicsElement);

      reason = reason || applyToCoordinates(element, matrix === null ? config.precision.max : precisionOf(matrix, config.precision));
    }

    byId("tf-message").textContent = reason || "-";

    if (reason === "") {
      commit();

      overlay.redraw();
    }

    show();
  });

  byId("tf-reset").addEventListener("click", () => {
    commits = 0;

    byId("tf-message").textContent = "-";

    selection.select([]);

    doc.setText(INITIAL, "url");

    selection.sync();

    show();
  });

  canvas.addEventListener("pointerdown", () => canvas.focus());

  doc.setText(INITIAL, "url");

  show();
});
