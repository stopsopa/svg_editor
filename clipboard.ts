/** Case study of clipboard.controller.ts. */
import { lookOf, toClipboardText } from "./clipboard.controller.ts";
import { cloneWithNewIds } from "./selection.lib.ts";
import { sanitizeSvg } from "./sanitize.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const sun = `<radialGradient id="sun"><stop stop-color="#fff3c4"/><stop offset="1" stop-color="#f9ab00"/></radialGradient>`;

/** group with its own gradient inside, copied next to itself */
const badge = `<g id="badge"><radialGradient id="light"><stop stop-color="#e8f0fe"/><stop offset="1" stop-color="#1a73e8"/></radialGradient><circle cx="28" cy="30" r="18" fill="url(#light)"/></g>`;

const icon = (): SVGSVGElement =>
  sanitizeSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke="#188038" stroke-width="3"><path id="icon" d="M50 44V20l15 14l15-14v24"/></svg>`,
  ).root as SVGSVGElement;

/** the copy gets green, to see which one is really changed */
function paintCopy(root: SVGSVGElement, copy: Element): void {
  root.append(copy);

  copy.setAttribute("transform", "translate(44 0)");

  copy.querySelector("stop:last-of-type")?.setAttribute("stop-color", "#188038");
}

startToolPage({
  slug: "clipboard",
  text: svgOf(
    `<defs>${sun}</defs><circle id="a" cx="28" cy="30" r="16" fill="url(#sun)"/><rect id="b" x="60" y="18" width="24" height="24" fill="#1a73e8"/>`,
  ),
  tools: ["select"],
  side: "tree",
  cards: () => [
    markupCard(
      "C1",
      "The group is copied together with its gradient, then the copy is painted green. Two gradients have the same name now.",
      "The first one with this name wins, so painting of the copy does nothing.",
      {
        markup: badge,
        button: "copy and paint green",
        naive: (root) => paintCopy(root, (root.querySelector("#badge") as Element).cloneNode(true) as Element),
        fixed: (root) =>
          paintCopy(
            root,
            cloneWithNewIds(
              [root.querySelector("#badge") as Element],
              (id) => root.querySelector(`#${id}`) !== null,
            )[0],
          ),
      },
    ),
    markupCard(
      "C2",
      "Only the circle is copied to a new document. Its color was somewhere else.",
      "In the new place there is no gradient, the circle has no color.",
      {
        markup: `<defs>${sun}</defs><circle cx="50" cy="30" r="22" fill="url(#sun)" stroke="#5f6368"/>`,
        button: "to a new document",
        naive: (root) => root.replaceChildren(root.querySelector("circle") as Element),
        fixed: (root) => {
          const text = toClipboardText([root.querySelector("circle") as Element], root);

          root.replaceChildren(...(sanitizeSvg(text).root as SVGSVGElement).childNodes);
        },
      },
    ),
    markupCard(
      "C3",
      "An icon drawn with lines is pasted. Its color and width of lines are written in its <svg>, not in the lines.",
      "Only elements were taken. Without the look from <svg> they are black spots.",
      {
        markup: `<rect x="6" y="18" width="24" height="24" fill="#1a73e8"/>`,
        button: "paste the icon",
        naive: (root) => root.append(...icon().children),
        fixed: (root) => {
          const pasted = icon();

          const look = lookOf(pasted, root) as SVGElement;

          look.append(...pasted.children);

          root.append(look);
        },
      },
    ),
  ],
});
