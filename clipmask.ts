/** Case study of clipmask.lib.ts. */
import { coverWith } from "./clipmask.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const get = (root: Element, id: string): SVGGraphicsElement => root.querySelector(`#${id}`) as SVGGraphicsElement;

const photo = (id: string, rest = ""): string =>
  `<g id="${id}" ${rest}><rect width="50" height="40" fill="#1a73e8"/><circle cx="25" cy="20" r="14" fill="#fbbc04"/><path d="M0 32L20 18L50 40H0z" fill="#188038"/></g>`;

startToolPage({
  slug: "clipmask",
  text: svgOf(
    `${photo("photo", `transform="translate(6 10)"`)}<circle id="window" cx="31" cy="30" r="15" fill="#fff" stroke="#202124"/><rect id="blue" x="66" y="12" width="28" height="36" fill="#1a73e8"/><path id="fade" d="M66 12h28L66 48z" fill="#bbb"/>`,
  ),
  tools: ["select"],
  side: "tree",
  cards: () => [
    markupCard(
      "C1",
      "The picture is moved by a transform. The circle lies over it, but its numbers are read in the coordinates of the picture.",
      "The window shows another place than the one which was chosen.",
      {
        markup: `${photo("p", `transform="translate(40 14)"`)}<circle id="w" cx="60" cy="34" r="14" fill="#fff" fill-opacity=".5"/>`,
        button: "clip",
        naive: (root) => {
          root.insertAdjacentHTML("afterbegin", `<clipPath id="clip"><circle cx="60" cy="34" r="14"/></clipPath>`);

          get(root, "w").remove();

          get(root, "p").setAttribute("clip-path", "url(#clip)");
        },
        fixed: (root) => coverWith(root, get(root, "w"), [get(root, "p")], "clip-path"),
      },
    ),
    markupCard(
      "C2",
      "A mask works only in a box around the element. For a horizontal line the box has no height.",
      "Everything is allowed by the white rectangle, and nothing is visible.",
      {
        markup: `<path id="p" d="M10 30H90" stroke="#1a73e8" stroke-width="12"/><rect id="w" x="20" y="10" width="50" height="40" fill="#fff" fill-opacity=".6"/>`,
        button: "mask",
        naive: (root) => {
          root.insertAdjacentHTML(
            "afterbegin",
            `<mask id="mask"><rect x="20" y="10" width="50" height="40" fill="#fff"/></mask>`,
          );

          get(root, "w").remove();

          get(root, "p").setAttribute("mask", "url(#mask)");
        },
        fixed: (root) => {
          get(root, "w").removeAttribute("fill-opacity");

          coverWith(root, get(root, "w"), [get(root, "p")], "mask");
        },
      },
    ),
  ],
});
