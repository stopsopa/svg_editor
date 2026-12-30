/**
 * Direction and place of a gradient changed on the canvas: ends of a linear one, centre and radius of a radial one.
 *
 * Numbers of a gradient are in one of two systems: parts of the box of the shape (0 - 1) or units of the document,
 * and it can have a transform of its own. Everything is one matrix here, so the mouse always meets the handle.
 */
import { screenMatrix } from "./coords.lib.ts";
import {
  apply,
  formatNumber,
  invert,
  multiply,
  parseTransform,
  precisionFor,
  unitsPerPx,
  type Matrix,
  type Point,
} from "./geometry.lib.ts";
import { drawHandle, followPointer, svgElement, type Overlay } from "./overlay.lib.ts";
import { idFromUrl, ownDefinition } from "./paint.lib.ts";
import { resolveProp, writeProp } from "./styleprop.lib.ts";

export type GradientHost = {
  overlay: Overlay;
  root: () => SVGSVGElement;
  /** the only selected element, null: nothing to show */
  element: () => SVGGraphicsElement | null;
  changed: (finished: boolean) => void;
};

type Paint = "fill" | "stroke";

type Handle = { name: string; at: Point };

const PRECISION = { max: 4, stepsPerPx: 10 };

/** Also "50%" and values taken from another gradient by href */
function read(gradient: Element, name: string, otherwise: number): number {
  const text = gradient.getAttribute(name);

  if (text !== null) {
    return text.trim().endsWith("%") ? parseFloat(text) / 100 : parseFloat(text) || 0;
  }

  const id = (gradient.getAttribute("href") || gradient.getAttribute("xlink:href"))?.replace(/^#/, "");

  const parent = id ? gradient.closest("svg")?.querySelector(`#${CSS.escape(id)}`) : null;

  return parent && parent !== gradient ? read(parent, name, otherwise) : otherwise;
}

/** numbers of the gradient -> screen */
function matrixOf(gradient: Element, element: SVGGraphicsElement): Matrix | null {
  const onScreen = screenMatrix(element);

  if (onScreen === null) {
    return null;
  }

  const own = parseTransform(gradient.getAttribute("gradientTransform") || "");

  if (gradient.getAttribute("gradientUnits") === "userSpaceOnUse") {
    return multiply(onScreen, own);
  }

  const { x, y, width, height } = element.getBBox();

  // the box of a straight line has no area, browsers don't draw such a gradient at all
  return width > 0 && height > 0
    ? multiply(multiply(onScreen, { a: width, b: 0, c: 0, d: height, e: x, f: y }), own)
    : null;
}

function handlesOf(gradient: Element): Handle[] {
  const n = (name: string, otherwise: number): number => read(gradient, name, otherwise);

  if (gradient.localName === "linearGradient") {
    return [
      { name: "start", at: { x: n("x1", 0), y: n("y1", 0) } },
      { name: "end", at: { x: n("x2", 1), y: n("y2", 0) } },
    ];
  }

  const centre = { x: n("cx", 0.5), y: n("cy", 0.5) };

  return [
    { name: "centre", at: centre },
    { name: "radius", at: { x: centre.x + n("r", 0.5), y: centre.y } },
  ];
}

export function mountGradient(
  { overlay, root, element, changed }: GradientHost,
  options: { size: number; hitTolerance: number; color: string },
): void {
  function gradientOf(target: SVGGraphicsElement, paint: Paint): Element | null {
    const id = idFromUrl(resolveProp(target, paint).declared);

    const found = id ? root().querySelector(`#${CSS.escape(id)}`) : null;

    return found && /^(linear|radial)Gradient$/.test(found.localName) ? found : null;
  }

  function start(event: PointerEvent, target: SVGGraphicsElement, paint: Paint, name: string): void {
    event.stopPropagation();

    let gradient = gradientOf(target, paint) as Element;

    const matrix = matrixOf(gradient, target);

    const inverse = matrix && invert(matrix);

    if (!inverse) {
      return;
    }

    const decimals = precisionFor(unitsPerPx(matrix), PRECISION);

    let copied = false;

    followPointer(overlay.canvas, event, {
      move: (client) => {
        if (!copied) {
          copied = true;

          // other shapes with the same gradient should not change
          gradient =
            ownDefinition(root(), target, gradient.id, (id) => writeProp(target, paint, `url(#${id})`)) || gradient;
        }

        const p = apply(inverse, client);

        const set = (key: string, value: number): void => gradient.setAttribute(key, formatNumber(value, decimals));

        if (name === "radius") {
          const [centre] = handlesOf(gradient);

          set("r", Math.max(10 ** -decimals, Math.hypot(p.x - centre.at.x, p.y - centre.at.y)));
        } else {
          const [x, y] = { start: ["x1", "y1"], end: ["x2", "y2"], centre: ["cx", "cy"] }[name] as [string, string];

          set(x, p.x);

          set(y, p.y);

          // the focus drawn away from the centre is a rare effect, left behind it would look like a mistake
          if (name === "centre") {
            gradient.removeAttribute("fx");

            gradient.removeAttribute("fy");
          }
        }

        changed(false);

        overlay.flush();
      },
      end: () => {
        if (copied) {
          changed(true);
        }
      },
    });
  }

  overlay.layer("gradient", (g) => {
    const target = element();

    if (target === null) {
      return;
    }

    for (const paint of ["fill", "stroke"] as const) {
      const gradient = gradientOf(target, paint);

      const matrix = gradient && matrixOf(gradient, target);

      if (!gradient || !matrix) {
        continue;
      }

      const places = handlesOf(gradient).map(({ name, at }) => ({ name, at: overlay.toOverlay(apply(matrix, at)) }));

      const [a, b] = places;

      // light line under the dark one: visible on any colors
      for (const [stroke, width] of [
        ["#fff", 4],
        [options.color, 1.5],
      ] as const) {
        g.append(svgElement("line", { x1: a.at.x, y1: a.at.y, x2: b.at.x, y2: b.at.y, stroke, "stroke-width": width }));
      }

      for (const { name, at } of places) {
        const handle = drawHandle(g, {
          at,
          shape: "circle",
          size: options.size,
          hitTolerance: options.hitTolerance,
          color: options.color,
          testid: `gradient-${paint}-${name}`,
        });

        handle.addEventListener("pointerdown", (event) => {
          if (event.button === 0) {
            start(event, target, paint, name);
          }
        });
      }
    }
  });
}
