/**
 * Simple text: lines of plain characters. Everything more complex is not touched, see isSimpleText in opaque.lib.ts.
 *
 * SVG has no line breaks and collapses spaces. Lines are <tspan> elements moved down by dy, and when spaces matter the
 * element gets xml:space="preserve". Content is always set as text, so "<" typed by the user stays a character.
 */
const NS = "http://www.w3.org/2000/svg";

const XML = "http://www.w3.org/XML/1998/namespace";

/** Spaces which would be lost: at the ends, doubled, tabs */
export const needsPreserve = (lines: string[]): boolean => lines.some((line) => /^\s|\s$|\s\s|\t/.test(line));

export function readLines(element: Element): string[] {
  const spans = [...element.children].filter((e) => e.localName === "tspan");

  const preserve = element.getAttributeNS(XML, "space") === "preserve";

  const clean = (text: string): string => (preserve ? text.replace(/\n/g, " ") : text.replace(/\s+/g, " ").trim());

  if (spans.length === 0) {
    return [clean(element.textContent || "")];
  }

  // text written before the first tspan is a line too
  const before = clean(
    [...element.childNodes]
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.nodeValue)
      .join(""),
  );

  return [...(before.trim() ? [before] : []), ...spans.map((e) => clean(e.textContent || ""))];
}

export function writeLines(element: Element, lines: string[], lineHeight: number): void {
  if (needsPreserve(lines)) {
    element.setAttributeNS(XML, "xml:space", "preserve");
  } else {
    element.removeAttributeNS(XML, "space");
  }

  if (lines.length === 1) {
    element.textContent = lines[0];

    return;
  }

  const x = element.getAttribute("x") || "0";

  element.replaceChildren(
    ...lines.map((line, i) => {
      const span = document.createElementNS(NS, "tspan");

      span.setAttribute("x", x);

      if (i > 0) {
        span.setAttribute("dy", `${lineHeight}em`);
      }

      // a line without any character has no height, the next one would jump on it
      span.textContent = line === "" ? "\u200b" : line;

      return span;
    }),
  );
}

export const stripMarkers = (lines: string[]): string[] => lines.map((line) => line.replaceAll("\u200b", ""));

export type Align = "start" | "middle" | "end";

/** Changes text-anchor so that the picture stays in place: x is moved to the other side of the text */
export function changeAlign(element: SVGTextElement, align: Align): void {
  const before = element.getBBox();

  element.setAttribute("text-anchor", align);

  if (align === "start") {
    element.removeAttribute("text-anchor");
  }

  const shift = before.x - element.getBBox().x;

  const x = Math.round(((Number(element.getAttribute("x")) || 0) + shift) * 1000) / 1000;

  element.setAttribute("x", String(x));

  element.querySelectorAll("tspan").forEach((span) => span.setAttribute("x", String(x)));
}
