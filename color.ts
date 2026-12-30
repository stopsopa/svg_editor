/** Case study of colors in paint.panel.ts. */
import { collectColors } from "./styleprop.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const DOTS = `<circle cx="20" cy="30" r="12" fill="red"/><circle cx="50" cy="30" r="12" fill="#f00"/><circle cx="80" cy="30" r="12" fill="rgb(255, 0, 0)"/>`;

startToolPage({
  slug: "color",
  text: svgOf(
    `<rect id="a" x="6" y="12" width="20" height="34" fill="tomato"/><rect id="b" x="32" y="12" width="20" height="34" fill="#1a73e8"/><rect id="c" x="58" y="12" width="20" height="34" fill="#FBBC04" stroke="#188038" stroke-width="3"/>`,
  ),
  tools: ["select"],
  side: "properties",
  cards: () => [
    markupCard(
      "P1",
      "red, #f00 and rgb(255, 0, 0) are the same color. Compared as texts they are three.",
      "The palette fills with colors which look the same.",
      {
        markup: DOTS,
        button: "make a palette",
        naive: (root) =>
          `palette: ${[...new Set([...root.querySelectorAll("circle")].map((e) => e.getAttribute("fill")))].join(" | ")}`,
        fixed: (root) =>
          `palette: ${collectColors(root)
            .map((c) => c.text)
            .join(" | ")}`,
      },
    ),
  ],
});
