/**
 * Layer for everything the editor draws ABOUT the artwork: handles, selection, borders, guides.
 *
 * Why separate: graphics of the editor put inside of the user's svg would leak to the file, scale with zoom,
 * get deformed by transforms, covered by other shapes and repainted by styles of the document (see overlay.html).
 *
 * How it works:
 *   1. mountOverlay() builds two layers in one box: a host with shadow DOM where the artwork lives (styles of the
 *      document stay inside) and an <svg> on top of it, without viewBox: 1 unit = 1 screen pixel
 *   2. tools register a draw function for their layer. They never draw outside of it
 *   3. redraw() - called on every cause of movement - runs all of them once per animation frame
 *
 * Positions come from coords.lib.ts, toOverlay() converts them from client coordinates to the overlay.
 */
import type { Point } from "./geometry.lib.ts";

export type LayerName = "viewport" | "hint" | "hint2" | "selection" | "tool" | "gradient" | "frame" | "guides";

export type Overlay = {
  /** element with position: relative, both layers live in it */
  canvas: HTMLElement;
  /** where the artwork should be put. Inside of a shadow root */
  artwork: ShadowRoot;
  svg: SVGSVGElement;
  layer: (name: LayerName, draw: (g: SVGGElement) => void) => void;
  /** schedules drawing in the next animation frame */
  redraw: () => void;
  /** draws immediately, use when the artwork was changed and both have to appear in the same frame */
  flush: () => void;
  toOverlay: (client: Point) => Point;
  destroy: () => void;
};

const NS = "http://www.w3.org/2000/svg";

const LAYERS: LayerName[] = ["viewport", "hint", "hint2", "selection", "tool", "gradient", "frame", "guides"];

/** Creates svg element with attributes: svgElement("circle", { cx: 1, cy: 2, r: 3 }) */
export function svgElement<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(NS, name);

  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, String(value));
  }

  return element;
}

export function mountOverlay(canvas: HTMLElement): Overlay {
  const host = document.createElement("div");

  host.className = "canvas-artwork";

  const artwork = host.attachShadow({ mode: "open" });

  const svg = svgElement("svg", { class: "overlay", "data-testid": "overlay" });

  const groups = new Map(LAYERS.map((name) => [name, svgElement("g", { "data-layer": name })]));

  const draws = new Map<LayerName, (g: SVGGElement) => void>();

  svg.append(...groups.values());

  canvas.classList.add("canvas");

  canvas.append(host, svg);

  let frame = 0;

  function flush(): void {
    cancelAnimationFrame(frame);

    frame = 0;

    for (const [name, draw] of draws) {
      const g = groups.get(name) as SVGGElement;

      g.replaceChildren();

      draw(g);
    }
  }

  function redraw(): void {
    if (frame === 0) {
      frame = requestAnimationFrame(flush);
    }
  }

  const observer = new ResizeObserver(redraw);

  observer.observe(canvas);

  return {
    canvas,
    artwork,
    svg,
    layer: (name, draw) => {
      draws.set(name, draw);

      redraw();
    },
    redraw,
    flush,
    toOverlay: (client) => {
      const box = svg.getBoundingClientRect();

      return { x: client.x - box.x, y: client.y - box.y };
    },
    destroy: () => {
      cancelAnimationFrame(frame);

      observer.disconnect();

      host.remove();

      svg.remove();
    },
  };
}

export type HandleOptions = {
  at: Point; // in overlay coordinates
  shape: "square" | "circle" | "diamond";
  size: number;
  hitTolerance: number;
  color: string;
  filled?: boolean;
  testid: string;
};

/**
 * One handle: visible mark and a bigger transparent zone catching the pointer.
 * The returned group has data-hit, listeners can be added to it or found by event.target.closest("[data-hit]").
 */
export function drawHandle(g: SVGGElement, options: HandleOptions): SVGGElement {
  const { at, shape, size, hitTolerance, color, filled = false, testid } = options;

  const handle = svgElement("g", { "data-hit": "", "data-testid": testid });

  const look = { fill: filled ? color : "#fff", stroke: color, "stroke-width": 1.5 };

  const half = size / 2;

  const mark =
    shape === "circle"
      ? svgElement("circle", { cx: at.x, cy: at.y, r: half, ...look })
      : svgElement("rect", { x: at.x - half, y: at.y - half, width: size, height: size, ...look });

  if (shape === "diamond") {
    mark.setAttribute("transform", `rotate(45 ${at.x} ${at.y})`);
  }

  mark.classList.add("mark");

  handle.append(svgElement("circle", { cx: at.x, cy: at.y, r: hitTolerance, fill: "transparent" }), mark);

  g.append(handle);

  return handle;
}

export type DragHandlers = {
  move: (client: Point, event: PointerEvent) => void;
  end: (client: Point, event: PointerEvent) => void;
};

/**
 * Follows the pointer from pointerdown until it is released, also outside of the canvas and of the window.
 * Capture is taken by the canvas and not by the handle: handles are created again with every redraw.
 */
export function followPointer(canvas: HTMLElement, down: PointerEvent, handlers: DragHandlers): void {
  canvas.setPointerCapture(down.pointerId);

  const controller = new AbortController();

  const { signal } = controller;

  const at = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

  canvas.addEventListener("pointermove", (event) => handlers.move(at(event), event), { signal });

  const finish = (event: PointerEvent): void => {
    controller.abort();

    handlers.end(at(event), event);
  };

  canvas.addEventListener("pointerup", finish, { signal });

  canvas.addEventListener("pointercancel", finish, { signal });
}
