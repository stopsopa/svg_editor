/** Case study of offsetArea() from boolean.lib.ts. */
import { offsetArea, type Corners } from "./boolean.lib.ts";
import { getPaper } from "./pathops.actions.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const L = "M35 12h14v24h22v12h-36z";

const ghost = `<path d="${L}" fill="none" stroke="#202124" stroke-width=".6" stroke-dasharray="2 1"/>`;

const frame = (root: SVGSVGElement, corners: Corners): void =>
  root
    .querySelector("#x")
    ?.setAttribute("d", offsetArea(getPaper(), { d: "M34 18h32v24h-32z", evenodd: false }, 6, 0.05, false, corners));

startToolPage({
  slug: "offset",
  text: svgOf(
    `<path id="l" d="M12 10h12v24h16v12h-28z" fill="#1a73e8"/><path id="line" d="M54 44C54 14 70 14 72 28S88 44 92 14" fill="none" stroke="#188038" stroke-width="1.5"/>`,
  ),
  tools: ["select", "node"],
  side: "properties",
  cards: () => [
    markupCard(
      "J1",
      "The outline should be 5 further everywhere. Making the shape bigger moves far points more than the near ones.",
      "In some places 2, in others 9, and inside of the corner it went the other way.",
      {
        markup: `<path id="x" d="${L}" fill="#8ab4f8"/>${ghost}`,
        button: "offset 5",
        naive: (root) =>
          root.querySelector("#x")?.setAttribute("transform", "translate(53 30) scale(1.28) translate(-53 -30)"),
        fixed: (root) =>
          root.querySelector("#x")?.setAttribute("d", offsetArea(getPaper(), { d: L, evenodd: false }, 5, 0.05)),
      },
    ),
    markupCard(
      "J2",
      "A frame with sharp corners gets 6 bigger. It should still be a frame with sharp corners.",
      "Every point is exactly 6 away, and that makes corners round.",
      {
        markup: `<path id="x" d="M34 18h32v24h-32z" fill="#8ab4f8"/><path d="M34 18h32v24h-32z" fill="none" stroke="#202124" stroke-width=".6" stroke-dasharray="2 1"/>`,
        button: "offset 6",
        naive: (root) => frame(root, "round"),
        fixed: (root) => frame(root, "sharp"),
      },
    ),
  ],
});
