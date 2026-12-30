/** Case study of stroke and fill in paint.panel.ts. */
import { writeProp } from "./styleprop.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

startToolPage({
  slug: "style",
  text: svgOf(
    `<path id="a" d="M12 46 L30 14 L48 46" fill="none" stroke="#1a73e8" stroke-width="6"/><path id="b" d="M58 14 H90 M58 30 H90 M58 46 H90" fill="none" stroke="#202124" stroke-width="3"/>`,
  ),
  tools: ["select"],
  side: "properties",
  cards: () => [
    markupCard(
      "W1",
      'Somebody writes "thick" as the thickness of the line. Whatever was typed goes to the file.',
      "The browser ignores the attribute and the line gets the default 1.",
      {
        markup: `<path id="x" d="M10 30H90" stroke="#1a73e8" stroke-width="12"/>`,
        button: "stroke-width: thick",
        naive: (root) => root.querySelector("#x")?.setAttribute("stroke-width", "thick"),
        fixed: (root) => writeProp(root.querySelector("#x") as SVGElement, "stroke-width", "thick").warning || "",
      },
    ),
  ],
});
