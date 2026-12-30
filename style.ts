/**
 * Page script of style.html - case study of style.lib.ts.
 *
 * A circle with paint of its own, a square which gets its stroke from its group, and an image.
 * Buttons choose what is "selected"; the panel is the component the editor shows in Properties.
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { allows, classify } from "./opaque.lib.ts";
import { mountStylePanel } from "./style.lib.ts";

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="180" viewBox="0 0 210 90">
  <circle id="circle" cx="40" cy="45" r="28" fill="#fdd663" stroke="#202124" stroke-width="2"/>
  <g id="frame" stroke="#1a73e8" stroke-width="3" stroke-dasharray="1 3" stroke-linecap="round">
    <rect id="square" x="85" y="20" width="50" height="50" fill="none"/>
  </g>
  <image id="image" x="150" y="20" width="50" height="50" preserveAspectRatio="none" href="${PIXEL}"/>
</svg>`;

const sets: Record<string, string[]> = { circle: ["circle"], square: ["square"], both: ["circle", "square"], image: ["image"], mixed: ["circle", "image"], none: [] };

boot("style", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const doc = createDocument(byId("st-canvas"));

  doc.setText(INITIAL, "url");

  let chosen = "circle";

  const panel = mountStylePanel(byId("st-panel"), {
    selected: () => sets[chosen].map((id) => (doc.root() as SVGSVGElement).querySelector(`#${id}`) as Element),
    commit: () => doc.commit("canvas"),
    // an element without a tool is sealed: no paint is written onto it
    paintable: (element) => allows(classify(element.localName), "paint"),
    label: (element) => `<${element.localName}${element.id === "" ? "" : `#${element.id}`}>`,
    root: doc.root,
    options: { widths: config.stroke.widths, widthStep: config.stroke.widthStep, dashPresets: config.stroke.dashPresets, palette: config.color.palette },
    onWarning: (text) => {
      byId("st-warning").textContent = text;
    },
    testId: "st",
  });

  function show(): void {
    byId("st-source").textContent = doc.text();

    for (const name of Object.keys(sets)) {
      byId(`st-select-${name}`).classList.toggle("secondary", name !== chosen);
    }

    panel.render();
  }

  doc.subscribe(() => {
    byId("st-warning").textContent = "";

    show();
  });

  for (const name of Object.keys(sets)) {
    byId(`st-select-${name}`).addEventListener("click", () => {
      chosen = name;

      byId("st-warning").textContent = "";

      show();
    });
  }

  byId("st-panel").addEventListener("submit", (event) => event.preventDefault());

  show();
});
