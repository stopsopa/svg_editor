/** Case study of filter.lib.ts and filter.panel.ts. */
import { applyEffect } from "./filter.panel.ts";
import type { Effect } from "./filter.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const shape = (root: Element, id = "x"): SVGGraphicsElement => root.querySelector(`#${id}`) as SVGGraphicsElement;

const far: Effect = { preset: "shadow", dx: 24, dy: 14, blur: 1, color: "#d93025", opacity: 1 };

/** as most people write it: without any area */
function careless(root: SVGSVGElement, dx: number, dy: number): void {
  root.insertAdjacentHTML(
    "afterbegin",
    `<filter id="f"><feDropShadow dx="${dx}" dy="${dy}" stdDeviation="1" flood-color="#d93025" flood-opacity="1"/></filter>`,
  );

  shape(root).setAttribute("filter", "url(#f)");
}

const shared = `<filter id="s" filterUnits="userSpaceOnUse" x="0" y="0" width="100" height="60"><feDropShadow dx="3" dy="3" stdDeviation="1" flood-color="#5f6368" flood-opacity="1"/></filter>`;

const turbulent = `<filter id="own"><feTurbulence baseFrequency=".1" numOctaves="2"/><feDisplacementMap in="SourceGraphic" scale="6"/></filter>`;

startToolPage({
  slug: "filter",
  text: svgOf(
    `${turbulent}<rect id="a" x="10" y="14" width="26" height="26" fill="#1a73e8"/><path id="line" d="M44 52H92" stroke="#188038" stroke-width="3"/><circle id="custom" cx="70" cy="26" r="14" fill="#fbbc04" filter="url(#own)"/>`,
  ),
  tools: ["select"],
  side: "properties",
  cards: () => [
    markupCard(
      "L1",
      "The shadow is far from the shape. A filter draws only 10% outside of the shape, the rest is cut.",
      "Most of the red shadow is missing.",
      {
        markup: `<rect id="x" x="15" y="8" width="24" height="24" fill="#1a73e8"/>`,
        button: "far shadow",
        naive: (root) => careless(root, 24, 14),
        fixed: (root) => applyEffect(root, shape(root), far),
      },
    ),
    markupCard(
      "L2",
      "A horizontal line has no height. 10% of nothing is nothing, so the whole line disappears.",
      "The effect was supposed to add something.",
      {
        markup: `<path id="x" d="M15 26H85" stroke="#1a73e8" stroke-width="5"/>`,
        button: "shadow",
        naive: (root) => careless(root, 4, 6),
        fixed: (root) => applyEffect(root, shape(root), { ...far, dx: 4, dy: 6 }),
      },
    ),
    markupCard(
      "L3",
      "Two shapes use one filter. The shadow of the left one should get red.",
      "The filter was changed in place, for everybody.",
      {
        markup: `${shared}<rect id="x" x="12" y="14" width="26" height="26" fill="#1a73e8" filter="url(#s)"/><rect id="y" x="58" y="14" width="26" height="26" fill="#fbbc04" filter="url(#s)"/>`,
        button: "red shadow on the left",
        naive: (root) => root.querySelector("feDropShadow")?.setAttribute("flood-color", "#d93025"),
        fixed: (root) =>
          applyEffect(root, shape(root), { preset: "shadow", dx: 3, dy: 3, blur: 1, color: "#d93025", opacity: 1 }),
      },
    ),
    markupCard(
      "L4",
      "Somebody made a filter by hand. It isn't any of the ready effects, the editor thinks it is one anyway.",
      "Hours of somebody's work replaced with a shadow.",
      {
        markup: `${turbulent}<circle id="x" cx="50" cy="30" r="20" fill="#1a73e8" filter="url(#own)"/>`,
        button: "shadow",
        naive: (root) => {
          const filter = root.querySelector("#own") as Element;

          filter.innerHTML = `<feDropShadow dx="3" dy="3" stdDeviation="1"/>`;
        },
        fixed: (root) =>
          applyEffect(root, shape(root), { preset: "shadow", dx: 3, dy: 3, blur: 1, color: "#d93025", opacity: 1 }),
      },
    ),
  ],
});
