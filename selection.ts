/** Case study of selection.lib.ts and select.controller.ts. */
import { groupElements, ungroupElement } from "./selection.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const get = <T extends Element>(root: Element, selector: string): T => root.querySelector(selector) as T;

startToolPage({
  slug: "selection",
  text: svgOf(
    `<rect id="a" x="8" y="8" width="26" height="20" fill="#fbbc04"/><g id="g" transform="translate(50 12)"><circle id="c1" cx="6" cy="8" r="7" fill="#1a73e8"/><circle id="c2" cx="26" cy="8" r="7" fill="#188038"/></g><path id="p" d="M10 48h80" stroke="#202124" stroke-width="4"/>`,
  ),
  tools: ["select"],
  side: "tree",
  cards: () => [
    markupCard(
      "G1",
      "The group was moved and scaled, and its color is written on the group. Children taken out of it know nothing about that.",
      "Elements go to where their own numbers say, and lose their color.",
      {
        markup: `<g id="g" transform="translate(40 10) scale(2)" fill="#1a73e8"><rect width="12" height="8"/><circle cx="6" cy="14" r="4"/></g>`,
        button: "ungroup",
        naive: (root) => get(root, "g").replaceWith(...get(root, "g").childNodes),
        fixed: (root) => void ungroupElement(get<SVGGElement>(root, "g")),
      },
    ),
    markupCard(
      "G2",
      "The blue and the green square get grouped, the red one lies above them. The group put at the end covers it.",
      "The end of the document is the top of the picture.",
      {
        markup: `<rect id="b" x="10" y="8" width="26" height="26" fill="#1a73e8"/><rect id="g" x="34" y="8" width="26" height="26" fill="#188038"/><rect id="r" x="24" y="20" width="22" height="26" fill="#d93025"/>`,
        button: "group blue and green",
        naive: (root) => {
          const group = document.createElementNS("http://www.w3.org/2000/svg", "g");

          group.append(get(root, "#b"), get(root, "#g"));

          root.append(group);
        },
        fixed: (root) => void groupElements([get(root, "#b"), get(root, "#g")]),
      },
    ),
  ],
});
