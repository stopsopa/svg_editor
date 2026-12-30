/**
 * Gradients and patterns: definitions in <defs> to which fill or stroke points.
 *
 * A definition used by several shapes is copied before it is changed for one of them, and removed when nobody uses it.
 * Browser only, tested by paint.e2e.ts.
 */
import { formatNumber, multiply, parseTransform, rotation, scaling } from "./geometry.lib.ts";
import { cloneWithNewIds } from "./selection.lib.ts";
import { formatMatrix } from "./transform.lib.ts";

export type GradientKind = "linearGradient" | "radialGradient";

export type Stop = { offset: number; color: string; opacity: number };

const NS = "http://www.w3.org/2000/svg";

const create = (name: string, attributes: Record<string, string>): SVGElement => {
  const element = document.createElementNS(NS, name) as SVGElement;

  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));

  return element;
};

export function freeId(root: Element, base: string): string {
  const taken = (id: string): boolean => root.id === id || root.querySelector(`#${CSS.escape(id)}`) !== null;

  if (!taken(base)) {
    return base;
  }

  let n = 2;

  while (taken(`${base}-${n}`)) {
    n += 1;
  }

  return `${base}-${n}`;
}

export function defsOf(root: SVGSVGElement): Element {
  const existing = [...root.children].find((e) => e.localName === "defs");

  if (existing) {
    return existing;
  }

  const defs = create("defs", {});

  root.prepend(defs);

  return defs;
}

export const idFromUrl = (value: string | null): string | null => value?.match(/url\(\s*['"]?#([^'")]+)/)?.[1] || null;

/** Everything pointing to an id, also from inline styles and other definitions */
export function usersOf(root: SVGSVGElement, id: string): Element[] {
  return [root, ...root.querySelectorAll("*")].filter((element) =>
    [...element.attributes].some(
      ({ name, value }) => idFromUrl(value) === id || (/href$/.test(name) && value === `#${id}`),
    ),
  );
}

/** Removes a definition made by the editor when it is not needed any more. In <style> it still can be used */
export function removeUnused(root: SVGSVGElement, id: string | null): void {
  const element = id ? root.querySelector(`#${CSS.escape(id)}`) : null;

  const inStyles = [...root.querySelectorAll("style")].some((s) => s.textContent?.includes(`#${id}`));

  if (element && id && !inStyles && usersOf(root, id).length === 0) {
    const parent = element.parentElement;

    element.remove();

    if (parent?.localName === "defs" && parent.children.length === 0) {
      parent.remove();
    }
  }
}

export function createGradient(root: SVGSVGElement, kind: GradientKind, stops: Stop[]): SVGElement {
  const gradient = create(kind, { id: freeId(root, "gradient") });

  defsOf(root).append(gradient);

  writeStops(gradient, stops);

  return gradient;
}

/** Stops can be taken from another gradient by href */
function stopElements(gradient: Element): Element[] {
  const own = [...gradient.children].filter((e) => e.localName === "stop");

  const id = (gradient.getAttribute("href") || gradient.getAttribute("xlink:href"))?.replace(/^#/, "");

  const parent = id && own.length === 0 ? gradient.closest("svg")?.querySelector(`#${CSS.escape(id)}`) : null;

  return parent && parent !== gradient ? stopElements(parent) : own;
}

export function readStops(gradient: Element): Stop[] {
  return stopElements(gradient).map((stop) => {
    const style = (stop as SVGElement).style;

    const offset = stop.getAttribute("offset") || "0";

    return {
      offset: Math.min(
        1,
        Math.max(0, offset.trim().endsWith("%") ? parseFloat(offset) / 100 : parseFloat(offset) || 0),
      ),
      color: style.getPropertyValue("stop-color") || stop.getAttribute("stop-color") || "black",
      opacity: Number(style.getPropertyValue("stop-opacity") || stop.getAttribute("stop-opacity") || 1),
    };
  });
}

export function writeStops(gradient: Element, stops: Stop[]): void {
  [...gradient.children].filter((e) => e.localName === "stop").forEach((e) => e.remove());

  gradient.append(
    ...stops.map(({ offset, color, opacity }) =>
      create("stop", {
        offset: formatNumber(offset, 3),
        "stop-color": color,
        ...(opacity < 1 ? { "stop-opacity": formatNumber(opacity, 2) } : {}),
      }),
    ),
  );
}

/** Direction of a linear gradient: from one side of the shape to the other. 0 = to the right, 90 = down */
export function writeAngle(gradient: Element, degrees: number): void {
  const angle = (degrees * Math.PI) / 180;

  const [x, y] = [Math.cos(angle) / 2, Math.sin(angle) / 2];

  // longer for diagonals, so corners get pure colors of the ends
  const k = Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle));

  const values = { x1: 0.5 - x * k, y1: 0.5 - y * k, x2: 0.5 + x * k, y2: 0.5 + y * k };

  Object.entries(values).forEach(([name, value]) => gradient.setAttribute(name, formatNumber(value, 3)));

  gradient.removeAttribute("gradientUnits");

  gradient.removeAttribute("gradientTransform");
}

export function readAngle(gradient: Element): number {
  const n = (name: string, otherwise: number): number => {
    const text = gradient.getAttribute(name);

    return text === null ? otherwise : text.endsWith("%") ? parseFloat(text) / 100 : parseFloat(text);
  };

  return Math.round((Math.atan2(n("y2", 0) - n("y1", 0), n("x2", 1) - n("x1", 0)) * 180) / Math.PI);
}

/**
 * Tiles 8 x 8: names of elements with attributes. Every shape lies whole inside of its tile, what goes over the edge
 * is cut off. The first color is the main one, the second one is the background.
 */
const TILES: Record<string, [string, Record<string, string>]> = {
  stripes: ["rect", { width: "4", height: "8" }],
  dots: ["circle", { cx: "4", cy: "4", r: "2" }],
  grid: ["path", { d: "M0 0h8v1h-7v7h-1z" }],
  checks: ["path", { d: "M0 0h4v4h-4zM4 4h4v4h-4z" }],
};

export const PATTERNS = Object.keys(TILES);

const TILE = 8;

/** size: of one tile, in units of the document */
export function createPattern(root: SVGSVGElement, kind: string, color: string, size: number): SVGElement {
  const pattern = create("pattern", {
    id: freeId(root, kind),
    width: String(TILE),
    height: String(TILE),
    patternUnits: "userSpaceOnUse",
  });

  const [name, attributes] = TILES[kind];

  pattern.append(
    create("rect", { width: String(TILE), height: String(TILE), fill: "#ffffff" }),
    create(name, { ...attributes, fill: color }),
  );

  defsOf(root).append(pattern);

  writePatternTransform(pattern, { angle: 0, scale: size / TILE });

  return pattern;
}

export type PatternTransform = { angle: number; scale: number };

const patternMatrix = (pattern: Element) => parseTransform(pattern.getAttribute("patternTransform") || "");

export function readPatternTransform(pattern: Element): PatternTransform {
  const { a, b } = patternMatrix(pattern);

  return { angle: Math.round((Math.atan2(b, a) * 180) / Math.PI), scale: Math.hypot(a, b) };
}

/** Works for any pattern: only the difference is added, so its place and slant stay */
export function writePatternTransform(pattern: Element, next: PatternTransform): void {
  const before = readPatternTransform(pattern);

  const own = patternMatrix(pattern);

  const simple =
    own.e === 0 && own.f === 0 && Math.abs(own.a - own.d) < 1e-6 && Math.abs(own.b + own.c) < 1e-6 && before.scale > 0;

  const { angle } = next;

  // 0 can't be undone by multiplying
  const scale = Math.max(1e-4, next.scale);

  const text = simple
    ? `${angle === 0 ? "" : `rotate(${formatNumber(angle, 2)})`}${Math.abs(scale - 1) < 1e-6 ? "" : `scale(${formatNumber(scale, 4)})`}`
    : formatMatrix(multiply(multiply(rotation(angle - before.angle), scaling(scale / (before.scale || 1))), own), 4);

  if (text) {
    pattern.setAttribute("patternTransform", text);
  } else {
    pattern.removeAttribute("patternTransform");
  }
}

export type PatternColor = { element: SVGElement; name: "fill" | "stroke"; text: string };

/** Colors written in the pattern, those of the main shape first and of the background after it */
export function patternColors(pattern: Element): PatternColor[] {
  return [...pattern.querySelectorAll<SVGElement>("*")]
    .reverse()
    .flatMap((element) =>
      (["fill", "stroke"] as const).map((name) => ({
        element,
        name,
        text: element.style?.getPropertyValue(name) || element.getAttribute(name) || "",
      })),
    )
    .filter(({ text }) => text !== "" && !/url\(/.test(text));
}

export function writePatternColor({ element, name }: PatternColor, value: string): void {
  if (element.style.getPropertyValue(name)) {
    element.style.setProperty(name, value);
  } else {
    element.setAttribute(name, value);
  }
}

/** Definition which can be changed for this element only: copied when somebody else uses it too */
export function ownDefinition(
  root: SVGSVGElement,
  element: Element,
  id: string,
  point: (id: string) => void,
): Element | null {
  const definition = root.querySelector(`#${CSS.escape(id)}`);

  if (!definition || usersOf(root, id).filter((e) => e !== element).length === 0) {
    return definition;
  }

  // names inside of a pattern have to be new too
  const [copy] = cloneWithNewIds([definition], (name) => root.querySelector(`#${CSS.escape(name)}`) !== null);

  definition.after(copy);

  point(copy.id);

  return copy;
}
