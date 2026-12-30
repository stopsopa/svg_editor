/** Case study of transform.lib.ts. */
import { formatNumber, scaling } from "./geometry.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";
import { around, moveElement, screenBox, takeSnapshot, transformElement, type Snapshot } from "./transform.lib.ts";

const shape = (root: Element): SVGGraphicsElement => root.querySelector("[id=x]") as SVGGraphicsElement;

const snapshot = (root: Element): Snapshot => takeSnapshot(shape(root)) as Snapshot;

/** pixels on the screen for units of the card */
const px = (root: SVGSVGElement, units: number): number => units * (root.getScreenCTM()?.a || 1);

const PRECISION = { max: 3, stepsPerPx: 10 };

startToolPage({
  slug: "transform",
  text: svgOf(
    `<path id="arrow" d="M10 30h24v-10l16 16l-16 16v-10h-24z" fill="#1a73e8"/><rect id="turned" x="66" y="16" width="20" height="14" fill="#fbbc04" transform="rotate(20 76 23)"/>`,
  ),
  tools: ["select", "node"],
  side: "properties",
  cards: () => [
    markupCard(
      "M1",
      "The rectangle is rotated. Moving it writes a new transform in the place of the old one.",
      "It was moved, and it also stopped being rotated.",
      {
        markup: `<rect id="x" x="30" y="20" width="30" height="16" fill="#1a73e8" transform="rotate(30 45 28)"/>`,
        button: "move right by 15",
        naive: (root) => shape(root).setAttribute("transform", "translate(15 0)"),
        fixed: (root) => moveElement(snapshot(root), { x: px(root, 15), y: 0 }, PRECISION),
      },
    ),
    markupCard(
      "M2",
      "Scaling is counted from the point 0,0 of the drawing, not from the shape.",
      "Twice as big, and twice as far from the corner.",
      {
        markup: `<rect id="x" x="40" y="24" width="16" height="10" fill="#188038"/>`,
        button: "2× bigger",
        naive: (root) => shape(root).setAttribute("transform", "scale(2)"),
        fixed: (root) => {
          const box = screenBox(shape(root));

          if (box) {
            const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

            transformElement(snapshot(root), around(centre, scaling(2)), PRECISION);
          }
        },
      },
    ),
    markupCard(
      "M3",
      "Every point is rounded on its own after moving, so each one goes to a slightly different place.",
      "In a small icon rounding is visible: equal steps are not equal any more.",
      {
        markup: `<path id="x" d="M1.4 5.6 L2.6 4.4 L3.8 5.6 L5 4.4 L6.2 5.6" fill="none" stroke="#202124" stroke-width=".3"/>`,
        viewBox: "0 0 10 8",
        button: "move by 1.3",
        naive: (root) =>
          shape(root).setAttribute(
            "d",
            (shape(root).getAttribute("d") || "").replace(
              /([\d.]+) ([\d.]+)/g,
              (_, x, y) => `${formatNumber(Number(x) + 1.3, 0)} ${y}`,
            ),
          ),
        fixed: (root) => moveElement(snapshot(root), { x: px(root, 1.3), y: 0 }, PRECISION),
      },
    ),
    markupCard(
      "M4",
      "The right end of the line should go down.",
      "The box around the line was made higher. The thickness and round ends were stretched with it.",
      {
        markup: `<line id="x" x1="20" y1="14" x2="80" y2="24" stroke="#1a73e8" stroke-width="8" stroke-linecap="round"/><g id="page"/>`,
        button: "end down",
        naive: (root) => root.querySelector("#x")?.setAttribute("transform", "translate(0 -42) scale(1 4)"),
        fixed: (root) => root.querySelector("#x")?.setAttribute("y2", "54"),
      },
    ),
  ],
});
