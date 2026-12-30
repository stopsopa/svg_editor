/**
 * Page script of shapes.html - case study of shapes.lib.ts.
 *
 * A drawing with a rotated and scaled group and a few ready shapes is hosted like in the editor
 * (document.lib.ts in a shadow root). mountShapes() draws new shapes into the root or into the group;
 * the convert buttons replace a ready shape by a path. Esc goes through the shortcuts registry.
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { precisionOf, screenMatrix } from "./coords.lib.ts";
import { createDocument } from "./document.lib.ts";
import { convertToPath, mountShapes } from "./shapes.lib.ts";
import type { DrawKind } from "./shapes.lib.ts";
import { createShortcuts, detectPlatform, mountShortcuts } from "./shortcuts.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 200 120">
  <g id="tilted" transform="translate(130,10) rotate(15) scale(1.5,1.2)">
    <rect id="frame" width="36" height="36" fill="none" stroke="#9aa0a6" stroke-dasharray="2 2" stroke-width="0.5"/>
  </g>
  <rect id="card" class="note" x="10" y="75" width="50" height="30" rx="8" fill="#8ab4f8" stroke="#202124" transform="rotate(-5 35 90)"/>
  <ellipse id="egg" cx="90" cy="95" rx="18" ry="12" fill="#fdd663"/>
  <polygon id="tri" points="115,108 145,108 130,82" fill="#81c995"/>
  <rect id="wide" x="155" y="88" width="15%" height="20" fill="#f28b82"/>
</svg>`;

const SVG = "http://www.w3.org/2000/svg";

boot("shapes", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const canvas = byId("sh-canvas");

  const artwork = document.createElement("div");

  artwork.setAttribute("data-testid", "sh-artwork");

  canvas.append(artwork);

  const doc = createDocument(artwork);

  let commits = 0;

  let kind: DrawKind = "rect";

  let into: "root" | "group" = "root";

  function show(): void {
    byId("sh-commits").textContent = String(commits);

    byId("sh-text").textContent = doc.text();

    for (const name of ["rect", "ellipse", "line"]) {
      byId(`sh-kind-${name}`).classList.toggle("secondary", name !== kind);
    }

    for (const name of ["root", "group"]) {
      byId(`sh-into-${name}`).classList.toggle("secondary", name !== into);
    }
  }

  const commit = (): void => {
    commits += 1;

    doc.commit("canvas");
  };

  const shapes = mountShapes(canvas, {
    kind: () => kind,
    parent: () => {
      const root = doc.root();

      return root === null ? null : into === "root" ? root : (root.querySelector("#tilted") as SVGGraphicsElement);
    },
    // paint of a new object comes from the config
    create: (tag) => {
      const element = document.createElementNS(SVG, tag);

      element.setAttribute("fill", config.color.defaultFill);

      element.setAttribute("stroke", config.color.defaultStroke);

      element.setAttribute("stroke-width", String(config.stroke.defaultWidth));

      return element;
    },
    commit,
    enabled: () => true,
    clickTolerancePx: config.pointer.clickTolerancePx,
    snapAngleDeg: config.snap.angleDeg,
    precision: config.precision,
    onChange: show,
    onFinish: (element) => {
      byId("sh-last").textContent = new XMLSerializer().serializeToString(element).replace(` xmlns="${SVG}"`, "");
    },
  });

  const shortcuts = createShortcuts({ bindings: config.shortcuts, platform: detectPlatform(navigator.platform) });

  shortcuts.register("stepBack", () => shapes.cancel());

  mountShortcuts(window, shortcuts, { canvas, tool: () => "draw" });

  for (const name of ["rect", "ellipse", "line"] as DrawKind[]) {
    byId(`sh-kind-${name}`).addEventListener("click", () => {
      kind = name;

      show();
    });
  }

  for (const name of ["root", "group"] as const) {
    byId(`sh-into-${name}`).addEventListener("click", () => {
      into = name;

      show();
    });
  }

  for (const id of ["card", "egg", "tri", "wide"]) {
    byId(`sh-convert-${id}`).addEventListener("click", () => {
      const root = doc.root();

      const element = root === null ? null : (root.querySelector(`#${id}`) as SVGGraphicsElement | null);

      if (element === null) {
        return;
      }

      const matrix = screenMatrix(element);

      const result = convertToPath(element, matrix === null ? config.precision.max : precisionOf(matrix, config.precision));

      if (typeof result === "string") {
        byId("sh-message").textContent = result;
      } else {
        byId("sh-last").textContent = new XMLSerializer().serializeToString(result).replace(` xmlns="${SVG}"`, "");

        commit();
      }

      show();
    });
  }

  byId("sh-reset").addEventListener("click", () => {
    commits = 0;

    byId("sh-last").textContent = "";

    byId("sh-message").textContent = "-";

    doc.setText(INITIAL, "url");

    show();
  });

  canvas.addEventListener("pointerdown", () => canvas.focus());

  doc.setText(INITIAL, "url");

  show();
});
