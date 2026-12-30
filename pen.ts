/**
 * Page script of pen.html - case study of pen.lib.ts (PLAN.md section 4.12).
 *
 * A drawing with a rotated and scaled group is hosted like in the editor (document.lib.ts in a shadow root,
 * overlay on top). mountPen() draws new paths into the root or into that group. Keys go through the
 * shortcuts registry like in the editor (Enter, Backspace, Esc); the buttons call the same functions.
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { mountOverlay } from "./overlay.lib.ts";
import { mountPen, penPath } from "./pen.lib.ts";
import { createShortcuts, detectPlatform, mountShortcuts } from "./shortcuts.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 200 120">
  <g id="tilted" transform="translate(120,20) rotate(15) scale(1.5,1.2)">
    <rect id="frame" width="40" height="40" fill="none" stroke="#9aa0a6" stroke-dasharray="2 2" stroke-width="0.5"/>
  </g>
</svg>`;

const SVG = "http://www.w3.org/2000/svg";

boot("pen", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const canvas = byId("pn-canvas");

  const artwork = document.createElement("div");

  artwork.setAttribute("data-testid", "pn-artwork");

  canvas.append(artwork);

  const doc = createDocument(artwork);

  const overlay = mountOverlay(canvas, config.overlay);

  let commits = 0;

  let into: "root" | "group" = "root";

  function show(): void {
    const state = pen.state();

    byId("pn-status").textContent = pen.drawing() ? `drawing: ${state.anchors.length} ${state.anchors.length === 1 ? "anchor" : "anchors"}` : "nothing is being drawn";

    canvas.setAttribute("data-anchors", String(state.anchors.length));

    byId("pn-d").textContent = penPath(state, 2);

    const root = doc.root();

    byId("pn-count").textContent = String(root === null ? 0 : root.querySelectorAll("path").length);

    byId("pn-commits").textContent = String(commits);

    byId("pn-text").textContent = doc.text();

    for (const name of ["root", "group"]) {
      byId(`pn-into-${name}`).classList.toggle("secondary", name !== into);
    }
  }

  const pen = mountPen(canvas, overlay, {
    parent: () => {
      const root = doc.root();

      return root === null ? null : into === "root" ? root : (root.querySelector("#tilted") as SVGGraphicsElement);
    },
    // paint of a new object comes from the config
    create: () => {
      const path = document.createElementNS(SVG, "path") as SVGPathElement;

      path.setAttribute("fill", config.color.defaultFill);

      path.setAttribute("stroke", config.color.defaultStroke);

      path.setAttribute("stroke-width", String(config.stroke.defaultWidth));

      path.setAttribute("stroke-linecap", config.stroke.defaultLinecap);

      path.setAttribute("stroke-linejoin", config.stroke.defaultLinejoin);

      return path;
    },
    commit: () => {
      commits += 1;

      doc.commit("canvas");
    },
    enabled: () => true,
    clickTolerancePx: config.pointer.clickTolerancePx,
    hitTolerancePx: config.overlay.hitTolerancePx,
    snapAngleDeg: config.snap.angleDeg,
    precision: config.precision,
    testId: "pn",
    onChange: show,
    onFinish: (path) => {
      byId("pn-last").textContent = path.getAttribute("d") || "";
    },
  });

  // ---- keys through the registry, draw tool always on ---------------------------------------------------
  const shortcuts = createShortcuts({ bindings: config.shortcuts, platform: detectPlatform(navigator.platform) });

  shortcuts.register("penFinish", () => pen.finish());

  shortcuts.register("penBackspace", () => pen.removeLast());

  shortcuts.register("stepBack", () => pen.cancel());

  mountShortcuts(window, shortcuts, { canvas, tool: () => "draw" });

  byId("pn-finish").addEventListener("click", () => pen.finish());

  byId("pn-back").addEventListener("click", () => pen.removeLast());

  byId("pn-cancel").addEventListener("click", () => pen.cancel());

  for (const name of ["root", "group"] as const) {
    byId(`pn-into-${name}`).addEventListener("click", () => {
      // switching where to draw is leaving the path: it is kept, like on a switch of the tool
      pen.finish();

      into = name;

      show();
    });
  }

  byId("pn-reset").addEventListener("click", () => {
    pen.cancel();

    commits = 0;

    byId("pn-last").textContent = "";

    doc.setText(INITIAL, "url");

    show();
  });

  canvas.addEventListener("pointerdown", () => canvas.focus());

  doc.setText(INITIAL, "url");

  show();
});
