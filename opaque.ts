/** Case study of opaque.lib.ts. */
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";
import { moveElement, takeSnapshot, type Snapshot } from "./transform.lib.ts";

const LETTERS = `<text id="letters" x="62 72 82" y="50" font-size="12" rotate="-10 0 10" fill="#d93025">SVG</text>`;

startToolPage({
  slug: "opaque",
  text: svgOf(
    `<symbol id="leaf" viewBox="0 0 10 10"><path d="M1 9C1 3 4 1 9 1c0 5-2 8-8 8z" fill="#188038"/></symbol><use id="one" href="#leaf" x="6" y="6" width="22" height="22"/><use id="two" href="#leaf" x="34" y="10" width="16" height="16" transform="rotate(15 42 18)"/><switch id="switch"><rect x="62" y="8" width="26" height="20" fill="#fbbc04"/></switch>${LETTERS}<circle id="moving" cx="20" cy="46" r="7" fill="#1a73e8"><animate attributeName="cx" values="20;50;20" dur="2s" repeatCount="indefinite"/></circle>`,
  ),
  tools: ["select"],
  side: "tree",
  cards: () => [
    markupCard(
      "Q1",
      "Each letter has its own place. A tool which only knows ordinary text moves the first number.",
      "One letter went away, two stayed. Moved from the outside all of them would go together.",
      {
        markup: LETTERS.replace('x="62 72 82"', 'x="20 34 48"').replace('y="50"', 'y="36"'),
        button: "move right by 30",
        naive: (root) => root.querySelector("text")?.setAttribute("x", "50 34 48"),
        fixed: (root) =>
          moveElement(
            takeSnapshot(root.querySelector("text") as SVGTextElement) as Snapshot,
            { x: 30 * (root.getScreenCTM()?.a || 1), y: 0 },
            { max: 3, stepsPerPx: 10 },
          ),
      },
    ),
  ],
});
