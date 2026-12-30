/**
 * Page script of clipmask.html - case study of clipmask.lib.ts.
 *
 * A rotated card with a circle on top, two squares with a star on top, and two bars which already share
 * a clip. The buttons call assign() and release() of the lib on those elements; the page shows the text
 * of the file and what the operation said.
 */
import { freeId } from "./clipboard.lib.ts";
import { assign, release } from "./clipmask.lib.ts";
import { boot } from "./common.ts";
import { createDocument } from "./document.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="450" height="300" viewBox="0 0 150 100">
  <defs>
    <clipPath id="clip"><rect id="slot" x="95" y="62" width="50" height="14"/></clipPath>
  </defs>
  <rect id="card" x="0" y="0" width="50" height="30" fill="#1a73e8" transform="translate(20,10) rotate(12)"/>
  <circle id="window" cx="48" cy="28" r="12" fill="#ffffff"/>
  <rect id="one" x="10" y="60" width="20" height="20" fill="#fbbc04"/>
  <rect id="two" x="34" y="60" width="20" height="20" fill="#34a853"/>
  <path id="star" d="M32 58 L37 68 L48 70 L40 78 L42 89 L32 84 L22 89 L24 78 L16 70 L27 68 Z" fill="#ffffff"/>
  <rect id="first" x="90" y="55" width="60" height="12" fill="#ea4335" clip-path="url(#clip)"/>
  <rect id="second" x="90" y="70" width="60" height="12" fill="#9334e6" clip-path="url(#clip)"/>
</svg>`;

boot("clipmask", () => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const doc = createDocument(byId("cm-canvas"));

  const root = (): SVGSVGElement => doc.root() as SVGSVGElement;

  const find = (id: string): Element => root().querySelector(`[id="${id}"]`) as Element;

  const free = (id: string): string => freeId(id, [root(), ...root().querySelectorAll("[id]")].map((element) => element.getAttribute("id") || ""));

  function show(message: string): void {
    byId("cm-message").textContent = message;

    byId("cm-source").textContent = doc.text();
  }

  byId("cm-clip").addEventListener("click", () => show(assign([find("card"), find("window")], "clip", { root: root(), freeId: free, decimals: 3 }) || "clipped"));

  byId("cm-mask").addEventListener("click", () => show(assign([find("card"), find("window")], "mask", { root: root(), freeId: free, decimals: 3 }) || "masked"));

  byId("cm-clip-pair").addEventListener("click", () => show(assign([find("one"), find("two"), find("star")], "clip", { root: root(), freeId: free, decimals: 3 }) || "clipped"));

  const letGo = (id: string): void => {
    const element = find(id);

    // the card may be clipped or masked
    const kind = element.hasAttribute("mask") ? "mask" : "clip";

    const result = release(element, kind, { root: root(), decimals: 3, freeId: free });

    show(typeof result === "string" ? result : `released: ${result.map((shape) => shape.getAttribute("id") || shape.localName).join(", ")} came back`);
  };

  byId("cm-release").addEventListener("click", () => letGo("card"));

  byId("cm-release-shared").addEventListener("click", () => letGo("first"));

  byId("cm-reset").addEventListener("click", () => {
    doc.setText(INITIAL, "url");

    show("-");
  });

  doc.setText(INITIAL, "url");

  show("-");
});
