/**
 * Page script of filter.html - case study of filter.lib.ts (PLAN.md section 4.17).
 *
 * A plain square, two squares sharing one preset shadow, a horizontal line and a shape with a filter this
 * module does not know. Buttons choose whose effect is edited; the panel is the component the editor shows.
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { mountFilterPanel } from "./filter.lib.ts";
import { normalizeColor } from "./styleprop.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="180" viewBox="0 0 210 90">
  <defs>
    <filter id="shadow" filterUnits="userSpaceOnUse" x="62" y="2" width="48" height="78"><feDropShadow dx="2" dy="2" stdDeviation="1" flood-color="#000000" flood-opacity="0.5"/></filter>
    <filter id="grey"><feColorMatrix type="saturate" values="0"/></filter>
  </defs>
  <rect id="box" x="15" y="15" width="30" height="30" fill="#1a73e8"/>
  <rect id="first" x="70" y="10" width="30" height="20" fill="#fbbc04" filter="url(#shadow)"/>
  <rect id="second" x="70" y="50" width="30" height="20" fill="#fbbc04" filter="url(#shadow)"/>
  <line id="line" x1="120" y1="30" x2="190" y2="30" stroke="#d93025" stroke-width="2"/>
  <rect id="odd" x="130" y="50" width="30" height="20" fill="#34a853" filter="url(#grey)"/>
</svg>`;

const targets = ["box", "first", "line", "odd"];

boot("filter", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const doc = createDocument(byId("fx-canvas"));

  doc.setText(INITIAL, "url");

  let target = "box";

  const panel = mountFilterPanel(byId("fx-panel"), {
    target: () => (doc.root() as SVGSVGElement).querySelector(`[id="${target}"]`) as SVGGraphicsElement,
    root: doc.root,
    commit: () => doc.commit("canvas"),
    defaults: config.filter,
    normalize: normalizeColor,
    onRefuse: (reason) => {
      byId("fx-warning").textContent = reason;
    },
    testId: "fx",
  });

  function show(): void {
    byId("fx-source").textContent = doc.text();

    for (const name of targets) {
      byId(`fx-target-${name}`).classList.toggle("secondary", name !== target);
    }

    panel.render();
  }

  doc.subscribe(() => {
    byId("fx-warning").textContent = "";

    show();
  });

  for (const name of targets) {
    byId(`fx-target-${name}`).addEventListener("click", () => {
      target = name;

      show();
    });
  }

  byId("fx-panel").addEventListener("submit", (event) => event.preventDefault());

  show();
});
