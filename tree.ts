/** Case study of tree.lib.ts and tree.view.ts. */
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";
import { renameId } from "./tree.view.ts";

const get = (root: Element, selector: string): Element => root.querySelector(selector) as Element;

const gradient = (id: string, color: string): string =>
  `<linearGradient id="${id}"><stop stop-color="${color}"/></linearGradient>`;

startToolPage({
  slug: "tree",
  text: svgOf(
    `<defs>${gradient("sun", "#fbbc04")}</defs><circle id="covered" cx="50" cy="30" r="10" fill="url(#sun)"/><g id="house"><rect id="wall" x="30" y="14" width="40" height="34" fill="#1a73e8"/><path id="roof" d="M26 14h48L50 2z" fill="#d93025"/></g><g id="empty"/>`,
  ),
  tools: ["select"],
  side: "tree",
  cards: () => [
    markupCard(
      "T1",
      "The circle takes its color from the gradient by its name. The gradient gets a new name and the color is gone.",
      "url(#sun) points to something what doesn't exist any more.",
      {
        markup: `<defs>${gradient("sun", "#f9ab00")}</defs><circle cx="50" cy="30" r="20" fill="url(#sun)"/>`,
        button: "sun → star",
        naive: (root) => void (get(root, "#sun").id = "star"),
        fixed: (root) => void renameId(root, get(root, "#sun"), "star"),
      },
    ),
    markupCard(
      "T2",
      "Two gradients: a and ab. Simple replacing of the text #a changes also the beginning of #ab.",
      "The right circle asks for #xb, nobody has such a name.",
      {
        markup: `<defs>${gradient("a", "#1a73e8")}${gradient("ab", "#188038")}</defs><circle cx="28" cy="30" r="16" fill="url(#a)"/><circle cx="72" cy="30" r="16" fill="url(#ab)"/>`,
        button: "a → x",
        naive: (root) => {
          get(root, "#a").id = "x";

          root
            .querySelectorAll("circle")
            .forEach((e) => e.setAttribute("fill", (e.getAttribute("fill") || "").replace("#a", "#x")));
        },
        fixed: (root) => void renameId(root, get(root, "#a"), "x"),
      },
    ),
  ],
});
