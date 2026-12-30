/** Case study of shapes.lib.ts and of drawing shapes in draw.controller.ts. */
import { toPathData } from "./shapes.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";
import { replaceWithPath } from "./transform.lib.ts";

const shape = (root: Element): SVGElement => root.querySelector("rect, circle") as SVGElement;

const convert = (root: SVGSVGElement): void => void replaceWithPath(shape(root));

const attributes = (e: Element): Record<string, string> =>
  Object.fromEntries([...e.attributes].map((a) => [a.name, a.value]));

function careless(root: SVGSVGElement, d: string, keep: string[]): void {
  const old = shape(root);

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");

  path.setAttribute("d", d);

  keep.forEach((name) => old.hasAttribute(name) && path.setAttribute(name, old.getAttribute(name) as string));

  old.replaceWith(path);
}

startToolPage({
  slug: "shapes",
  text: svgOf(
    `<rect id="card" x="8" y="10" width="34" height="24" rx="5" fill="#e8f0fe" stroke="#1a73e8" stroke-width="2"/><circle id="dot" cx="70" cy="24" r="13" fill="#fbbc04"/><polygon id="star" points="50,40 56,54 44,54" fill="#188038"/>`,
  ),
  tools: ["select", "rect", "ellipse", "line", "node"],
  tool: "rect",
  side: "properties",
  cards: () => [
    markupCard(
      "H1",
      "Conversion remembers four corners and forgets that they were round.",
      "Same width, same height, different picture.",
      {
        markup: `<rect x="20" y="10" width="60" height="40" rx="14" fill="#1a73e8"/>`,
        button: "convert to path",
        naive: (root) => careless(root, "M20 10 H80 V50 H20 Z", ["fill"]),
        fixed: convert,
      },
    ),
    markupCard(
      "H2",
      "The new element has the right outline and nothing else: no color, no rotation, no id.",
      "Everything what isn't geometry has to be taken over.",
      {
        markup: `<circle id="sun" cx="40" cy="0" r="16" fill="#f9ab00" stroke="#d93025" stroke-width="3" transform="translate(10 30)"/>`,
        button: "convert to path",
        naive: (root) => careless(root, toPathData("circle", attributes(shape(root))) || "", []),
        fixed: convert,
      },
    ),
    markupCard(
      "H3",
      "rx is 50, the rectangle is only 30 high. Browsers limit the radius, arcs taken literally cross each other.",
      "The browser draws rx not bigger than a half of the side.",
      {
        markup: `<rect x="20" y="15" width="60" height="30" rx="50" ry="15" fill="#188038"/>`,
        button: "convert to path",
        naive: (root) =>
          careless(
            root,
            "M70 15 H30 A50 15 0 0 1 80 30 V30 A50 15 0 0 1 30 45 H70 A50 15 0 0 1 20 30 V30 A50 15 0 0 1 70 15 Z",
            ["fill"],
          ),
        fixed: convert,
      },
    ),
  ],
});
