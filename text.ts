/** Case study of text.lib.ts and text.controller.ts. */
import { changeAlign, writeLines } from "./text.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const text = (root: Element): SVGTextElement => root.querySelector("text") as SVGTextElement;

const line = (content: string, y = 34): string =>
  `<text x="14" y="${y}" font-size="13" font-family="sans-serif">${content}</text>`;

startToolPage({
  slug: "text",
  text: svgOf(
    `<text id="simple" x="10" y="22" font-size="12" font-family="sans-serif">Hello</text><text id="complex" x="10 20 30 40" y="50" font-size="12" font-family="sans-serif" rotate="-15 0 15 30" fill="#d93025">wave</text>`,
  ),
  tools: ["select", "text"],
  tool: "text",
  side: "properties",
  cards: () => [
    markupCard(
      "X1",
      "The user types a <b> & c. Put into the document as markup, a part of it becomes an element.",
      "A piece of the text is gone, and with a script it would be worse.",
      {
        markup: line("?"),
        button: "type: a <b> & c",
        naive: (root) => void (text(root).innerHTML = "a <b></b> &amp; c"),
        fixed: (root) => writeLines(text(root), ["a <b> & c"], 1.2),
      },
    ),
    markupCard(
      "X2",
      "Three spaces between words. In SVG many spaces are one space.",
      "They are in the file, they are not in the picture.",
      {
        markup: line("a b"),
        button: "type: a   b",
        naive: (root) => void (text(root).textContent = "a   b"),
        fixed: (root) => writeLines(text(root), ["a   b"], 1.2),
      },
    ),
    markupCard(
      "X3",
      "Enter was pressed between two words. SVG doesn't know lines, the break is one more space.",
      "Every line has to be a separate element, moved down.",
      {
        markup: line("one", 24),
        button: "one ⏎ two",
        naive: (root) => void (text(root).textContent = "one\ntwo"),
        fixed: (root) => writeLines(text(root), ["one", "two"], 1.2),
      },
    ),
    markupCard(
      "X4",
      "Alignment says on which side of its point the text is written. Only the point stays, the text jumps.",
      "The user wanted another alignment, not another place.",
      {
        markup: `<path d="M50 5V55" stroke="#dadce0"/><text x="50" y="34" font-size="13" font-family="sans-serif">title</text>`,
        button: "align right",
        naive: (root) => text(root).setAttribute("text-anchor", "end"),
        fixed: (root) => changeAlign(text(root), "end"),
      },
    ),
  ],
});
