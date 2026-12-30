/** Case study of styleprop.lib.ts. naive = looks only at attributes. */
import { collectColors, resolveProp, writeProp } from "./styleprop.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const get = (root: Element, id = "x"): SVGElement => root.querySelector(`#${id}`) as SVGElement;

const RULE = `<style>.warn { fill: #d93025 }</style>`;

const square = (id: string, x: number, rest = ""): string =>
  `<rect id="${id}" x="${x}" y="15" width="26" height="30" ${rest}/>`;

startToolPage({
  slug: "styleprop",
  text: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><style>.warn { fill: red }</style><rect id="attribute" x="4" y="10" width="18" height="18" fill="red"/><rect id="inline" x="28" y="10" width="18" height="18" style="fill: red"/><rect id="rule" class="warn" x="52" y="10" width="18" height="18"/><g id="parent" fill="red"><rect id="inherited" x="76" y="10" width="18" height="18"/></g><rect id="current" x="100" y="10" width="18" height="18" fill="currentColor"/></svg>`,
  tools: ["select"],
  side: "properties",
  cards: () => [
    markupCard(
      "S1",
      "The square is red because its group is red. It has no fill of its own.",
      "The panel says black, the screen says red.",
      {
        markup: `<g fill="#d93025">${square("x", 37)}</g>`,
        button: "what color is it?",
        naive: (root) => `panel: ${get(root).getAttribute("fill") || "black"}`,
        fixed: (root) => `panel: ${resolveProp(get(root), "fill").declared}`,
      },
    ),
    markupCard(
      "S2",
      'The color is in style="". The attribute written next to it is weaker, so nothing changes.',
      "The file has two colors now and the picture is the same.",
      {
        markup: square("x", 37, `style="fill: #1a73e8"`),
        button: "make it green",
        naive: (root) => get(root).setAttribute("fill", "#188038"),
        fixed: (root) => void writeProp(get(root), "fill", "#188038"),
      },
    ),
    markupCard(
      "S3",
      "Only the left square should be green. Its color comes from a rule, which is used by two squares.",
      "Changed at the source, so changed everywhere.",
      {
        markup: `${RULE}${square("x", 15, `class="warn"`)}${square("y", 58, `class="warn"`)}`,
        button: "make the left one green",
        naive: (root) => void ((root.querySelector("style") as Element).textContent = ".warn { fill: #188038 }"),
        fixed: (root) => void writeProp(get(root), "fill", "#188038"),
      },
    ),
    markupCard(
      "S4",
      "currentColor means: take the color of the place where the icon is used. The browser answers with a ready color.",
      "Written back as a color, the icon will never adapt to a page again.",
      {
        markup: square("x", 37, `fill="currentColor"`),
        button: "read and write back",
        naive: (root) => get(root).setAttribute("fill", getComputedStyle(get(root)).fill),
        fixed: (root) => void writeProp(get(root), "fill", resolveProp(get(root), "fill").declared || ""),
      },
    ),
    markupCard(
      "S5",
      "Colors are kept in an attribute, in a style, in a rule and in a gradient.",
      "Only one of four was found.",
      {
        markup: `<style>#c { fill: #188038 }</style><defs><linearGradient id="g"><stop stop-color="#a142f4"/></linearGradient></defs><circle cx="15" cy="30" r="10" fill="#1a73e8"/><circle cx="38" cy="30" r="10" style="fill: #f9ab00"/><circle id="c" cx="61" cy="30" r="10"/><circle cx="84" cy="30" r="10" fill="url(#g)"/>`,
        button: "collect colors",
        naive: (root) =>
          `colors: ${[...root.querySelectorAll("[fill^='#']")].map((e) => e.getAttribute("fill")).join(" ")}`,
        fixed: (root) =>
          `colors: ${collectColors(root)
            .map((c) => c.text)
            .join(" ")}`,
      },
    ),
    markupCard(
      "S6",
      "The thickness is changed. The editor writes all properties again, in the notation of the browser.",
      "tomato became rgb(255, 99, 71). Nobody asked for that.",
      {
        markup: square("x", 37, `fill="tomato" stroke="#333" stroke-width="1"`),
        button: "thicker line",
        naive: (root) => {
          const { fill, stroke } = getComputedStyle(get(root));

          Object.entries({ fill, stroke, "stroke-width": "4" }).forEach(([name, value]) =>
            get(root).setAttribute(name, value),
          );
        },
        fixed: (root) => void writeProp(get(root), "stroke-width", "4"),
      },
    ),
  ],
});
