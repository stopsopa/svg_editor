/**
 * Clip paths and masks: one shape decides which part of others is visible.
 * Browser only, tested by clipmask.e2e.ts.
 */
import { apply, invert, multiply, type Matrix } from "./geometry.lib.ts";
import { defsOf, freeId, idFromUrl, removeUnused } from "./paint.lib.ts";
import { formatMatrix } from "./transform.lib.ts";

export type CoverKind = "clip-path" | "mask";

const NS = "http://www.w3.org/2000/svg";

/** Matrix from coordinates of one element to coordinates of the parent of another one */
function between(from: SVGGraphicsElement, to: SVGGraphicsElement): Matrix | null {
  const a = (from.parentElement as unknown as SVGGraphicsElement).getScreenCTM();

  const b = to.getScreenCTM();

  const back = b && invert(b);

  return a && back && multiply(back, a);
}

/**
 * The cover goes to <defs>, the rest of elements gets a reference to it. Each element has its own coordinates, in
 * which the cover is read, so elements with different transforms need separate covers.
 */
export function coverWith(
  root: SVGSVGElement,
  cover: SVGGraphicsElement,
  elements: SVGGraphicsElement[],
  kind: CoverKind,
): void {
  const made = new Map<string, string>();

  for (const element of elements) {
    const matrix = between(cover, element);

    if (matrix === null) {
      continue;
    }

    const text = formatMatrix(matrix, 4);

    let id = made.get(text);

    if (!id) {
      const definition = document.createElementNS(NS, kind === "mask" ? "mask" : "clipPath");

      id = freeId(root, kind === "mask" ? "mask" : "clip");

      definition.id = id;

      if (kind === "mask") {
        // by default a mask works only in a box 20% bigger than the element, thick lines could be cut
        definition.setAttribute("maskUnits", "userSpaceOnUse");

        const { x, y, width, height } = cover.getBBox();

        const corners = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]].map(([a, b]) =>
          apply(multiply(matrix, localMatrix(cover)), { x: a, y: b }),
        ); // prettier-ignore

        const xs = corners.map((p) => p.x);

        const ys = corners.map((p) => p.y);

        const pad = Math.max(width, height) * 0.1;

        const box = {
          x: Math.min(...xs) - pad,
          y: Math.min(...ys) - pad,
          width: Math.max(...xs) - Math.min(...xs) + pad * 2,
          height: Math.max(...ys) - Math.min(...ys) + pad * 2,
        };

        Object.entries(box).forEach(([name, value]) =>
          definition.setAttribute(name, String(Math.round(value * 1000) / 1000)),
        );
      }

      const copy = cover.cloneNode(true) as SVGGraphicsElement;

      if (made.size > 0) {
        copy.removeAttribute("id");
      }

      const own = cover.getAttribute("transform") || "";

      const transform = [text, own].filter((part) => part !== "").join(" ");

      if (transform) {
        copy.setAttribute("transform", transform);
      }

      definition.append(copy);

      defsOf(root).append(definition);

      made.set(text, id);
    }

    element.setAttribute(kind, `url(#${id})`);
  }

  cover.remove();
}

function localMatrix(element: SVGGraphicsElement): Matrix {
  return element.transform.baseVal.consolidate()?.matrix || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

export const coverOf = (element: Element, kind: CoverKind): string | null =>
  idFromUrl((element as SVGElement).style?.getPropertyValue(kind) || element.getAttribute(kind));

/** The cover comes back to the picture as a normal shape, over the element which it was covering */
export function releaseCover(root: SVGSVGElement, element: SVGGraphicsElement): SVGGraphicsElement[] {
  const released: SVGGraphicsElement[] = [];

  for (const kind of ["clip-path", "mask"] as const) {
    const id = coverOf(element, kind);

    const definition = id ? root.querySelector(`#${CSS.escape(id)}`) : null;

    if (!definition) {
      continue;
    }

    element.removeAttribute(kind);

    element.style.removeProperty(kind);

    if (element.getAttribute("style") === "") {
      element.removeAttribute("style");
    }

    for (const child of [...definition.children].reverse()) {
      const copy = child.cloneNode(true) as SVGGraphicsElement;

      // coordinates were those of the element, outside of it its transform has to be added
      const transform = [element.getAttribute("transform"), copy.getAttribute("transform")].filter(Boolean).join(" ");

      if (transform) {
        copy.setAttribute("transform", transform);
      }

      if (copy.id && root.querySelectorAll(`#${CSS.escape(copy.id)}`).length > 0) {
        child.removeAttribute("id");
      }

      element.after(copy);

      released.push(copy);
    }

    removeUnused(root, id);
  }

  return released;
}
