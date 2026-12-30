/** Case study of paint.lib.ts: gradients and patterns. */
import { createPattern, ownDefinition, readStops, removeUnused, writeStops } from "./paint.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const sky = `<defs><linearGradient id="sky"><stop offset="0" stop-color="#1a73e8"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>`;

const get = (root: Element, id: string): Element => root.querySelector(`#${id}`) as Element;

const recolor = (gradient: Element): void =>
  writeStops(
    gradient,
    readStops(gradient).map((s, i) => (i === 0 ? { ...s, color: "#d93025" } : s)),
  );

startToolPage({
  slug: "paint",
  text: svgOf(
    `${sky}<rect id="a" x="6" y="12" width="38" height="34" fill="url(#sky)"/><circle id="b" cx="72" cy="29" r="18" fill="url(#sky)"/>`,
  ),
  tools: ["select"],
  side: "properties",
  cards: () => [
    markupCard(
      "D1",
      "Both shapes point to one gradient. Only the square should get red.",
      "The definition is one, so the circle is red too.",
      {
        markup: `${sky}<rect id="x" x="8" y="12" width="36" height="36" fill="url(#sky)"/><circle id="y" cx="74" cy="30" r="18" fill="url(#sky)"/>`,
        button: "red square",
        naive: (root) => recolor(get(root, "sky")),
        fixed: (root) => {
          const x = get(root, "x");

          const own = ownDefinition(root, x, "sky", (id) => x.setAttribute("fill", `url(#${id})`));

          if (own) {
            recolor(own);
          }
        },
      },
    ),
    markupCard(
      "D2",
      "The square gets one plain color. Nobody uses the gradient any more, and it stays in the file.",
      "After an hour of trying colors there are twenty of them, all in the url.",
      {
        markup: `${sky}<rect id="x" x="32" y="12" width="36" height="36" fill="url(#sky)"/>`,
        button: "plain green",
        naive: (root) => get(root, "x").setAttribute("fill", "#188038"),
        fixed: (root) => {
          get(root, "x").setAttribute("fill", "#188038");

          removeUnused(root, "sky");
        },
      },
    ),
    markupCard(
      "D3",
      "The square gets dots. The easiest dot to write has its centre in 0,0, in the corner of the tile.",
      "What goes over the edge of the tile is cut off: a quarter of every dot is left.",
      {
        markup: `<rect id="x" x="30" y="10" width="40" height="40" stroke="#5f6368"/>`,
        button: "dots",
        naive: (root) => {
          const pattern = createPattern(root, "dots", "#1a73e8", 20);

          pattern.querySelector("circle")?.setAttribute("cx", "0");

          pattern.querySelector("circle")?.setAttribute("cy", "0");

          get(root, "x").setAttribute("fill", "url(#dots)");
        },
        fixed: (root) => {
          createPattern(root, "dots", "#1a73e8", 20);

          get(root, "x").setAttribute("fill", "url(#dots)");
        },
      },
    ),
  ],
});
