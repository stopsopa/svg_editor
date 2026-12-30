/**
 * Page script of paint.html - case study of paint.lib.ts.
 *
 * A plain square, two squares sharing one gradient, and a square whose gradient borrows its stops from
 * another one. Buttons choose whose fill is edited; the editor is the component the editor shows in its
 * Paint group.
 */
import { boot } from "./common.ts";
import { createDocument } from "./document.lib.ts";
import { mountGradientEditor } from "./paint.lib.ts";
import { normalizeColor } from "./styleprop.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="180" viewBox="0 0 210 90">
  <defs>
    <linearGradient id="shared"><stop offset="0" stop-color="#fbbc04"/><stop offset="1" stop-color="#ea4335"/></linearGradient>
    <linearGradient id="base"><stop offset="0" stop-color="#34a853"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
    <linearGradient id="link" href="#base" x1="0" y1="0" x2="0" y2="1"/>
  </defs>
  <rect id="plain" x="10" y="10" width="40" height="70" fill="#1a73e8"/>
  <rect id="first" x="60" y="10" width="40" height="30" fill="url(#shared)"/>
  <rect id="second" x="60" y="50" width="40" height="30" fill="url(#shared)"/>
  <rect id="linked" x="110" y="10" width="40" height="70" fill="url(#link)"/>
</svg>`;

boot("paint", () => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const doc = createDocument(byId("pa-canvas"));

  doc.setText(INITIAL, "url");

  let target = "plain";

  const editor = mountGradientEditor(byId("pa-panel"), {
    target: () => (doc.root() as SVGSVGElement).querySelector(`rect[id="${target}"]`),
    property: "fill",
    root: doc.root,
    commit: () => doc.commit("canvas"),
    normalize: normalizeColor,
    onRefuse: (reason) => {
      byId("pa-warning").textContent = reason;
    },
    testId: "pa",
  });

  function show(): void {
    byId("pa-source").textContent = doc.text();

    for (const name of ["plain", "first", "linked"]) {
      byId(`pa-target-${name}`).classList.toggle("secondary", name !== target);
    }

    editor.render();
  }

  doc.subscribe(() => {
    byId("pa-warning").textContent = "";

    show();
  });

  for (const name of ["plain", "first", "linked"]) {
    byId(`pa-target-${name}`).addEventListener("click", () => {
      target = name;

      byId("pa-warning").textContent = "";

      show();
    });
  }

  byId("pa-panel").addEventListener("submit", (event) => event.preventDefault());

  show();
});
