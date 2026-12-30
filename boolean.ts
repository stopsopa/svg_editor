/** Case study of boolean.lib.ts: operations on areas. */
import { combine } from "./boolean.lib.ts";
import { combineElements, dOf, getPaper } from "./pathops.actions.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const get = (root: Element, id: string): SVGGraphicsElement => root.querySelector(`#${id}`) as SVGGraphicsElement;

function careless(root: SVGSVGElement): void {
  const [a, b] = [get(root, "a"), get(root, "b")];

  const d = combine(
    getPaper(),
    "unite",
    [a, b].map((e) => ({ d: dOf(e), evenodd: false })),
  );

  b.remove();

  a.setAttribute("d", d);
}

const join = (root: SVGSVGElement): void => void combineElements(getPaper(), "unite", [get(root, "a"), get(root, "b")]);

startToolPage({
  slug: "boolean",
  text: svgOf(
    `<rect id="a" x="10" y="12" width="34" height="34" rx="4" fill="#1a73e8"/><circle id="b" cx="46" cy="30" r="15" fill="#fbbc04"/><path id="star" d="M78 10l5 12h13l-10 8l4 13l-12-8l-12 8l4-13l-10-8h13z" fill="#188038"/>`,
  ),
  tools: ["select", "node"],
  side: "properties",
  cards: () => [
    markupCard(
      "B1",
      "The yellow square lies next to the blue one, but its numbers say 0,0: the place comes from the transform of its group.",
      "Numbers were joined, not what is seen.",
      {
        markup: `<path id="a" d="M20 15h30v30h-30z" fill="#1a73e8"/><g transform="translate(45 25)"><path id="b" d="M0 0h30v25h-30z" fill="#fbbc04"/></g>`,
        button: "union",
        naive: careless,
        fixed: join,
      },
    ),
    markupCard(
      "B2",
      "The frame has a hole because of fill-rule: evenodd. The operation has to know about it.",
      "The hole is gone, although nothing has touched it.",
      {
        markup: `<path id="a" d="M15 8h40v44h-40z M25 18h20v24h-20z" fill="#1a73e8" fill-rule="evenodd"/><path id="b" d="M50 24h35v12h-35z" fill="#fbbc04"/>`,
        button: "union",
        naive: (root) => {
          careless(root);

          get(root, "a").removeAttribute("fill-rule");
        },
        fixed: join,
      },
    ),
  ],
});
