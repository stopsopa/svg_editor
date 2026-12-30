/**
 * Two things loosely called "canvas", kept apart:
 *   frame   the drawing area declared by the document (viewBox, width, height). Part of the file
 *   view    zoom and position, how the document is shown now. Never written to the file
 *
 * How the view works: the root <svg> of the document sits in two elements of the editor
 *   host   its viewBox is the view, zoom and pan change only this
 *   area   has the size of the frame. A root without width and height takes 100% of its parent, so it gets the right
 *          size without writing anything to the element of the user
 *
 * The first half of the file is pure maths, tested in node. createViewport() is the part with DOM.
 */
import { formatNumber, invert, apply, type Point, type Rect } from "./geometry.lib.ts";
import { svgElement, type Overlay } from "./overlay.lib.ts";

export type FrameSource = "viewBox" | "size" | "content";

export type Frame = {
  /** in units of the host, where the frame is drawn */
  rect: Rect;
  source: FrameSource;
  label: string;
};

export type FrameInput = { viewBox: string | null; width: string | null; height: string | null; content: Rect | null };

const UNITS: Record<string, number> = {
  "": 1,
  px: 1,
  pt: 4 / 3,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  em: 16,
  rem: 16,
};

/** Length in pixels, null for percents and everything what has no size of its own */
export function parseLength(value: string | null): number | null {
  const found = value?.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i);

  if (!found) {
    return null;
  }

  const unit = UNITS[found[2].toLowerCase()];

  const result = Number(found[1]) * (unit ?? NaN);

  return result > 0 ? result : null;
}

export function parseViewBox(value: string | null): Rect | null {
  const n = (value?.trim() || "").split(/[\s,]+/).map(Number);

  return n.length === 4 && n.every(Number.isFinite) && n[2] > 0 && n[3] > 0
    ? { x: n[0], y: n[1], width: n[2], height: n[3] }
    : null;
}

const short = (n: number): string => formatNumber(n, 2);

/** viewBox, then width + height, then the area of the content */
export function resolveFrame({ viewBox, width, height, content }: FrameInput): Frame {
  const box = parseViewBox(viewBox);

  const w = parseLength(width);

  const h = parseLength(height);

  if (box) {
    // one of the sizes given: the other one follows the proportions, as in the browser
    const ratio = box.height / box.width;

    const size = { width: w ?? (h ? h / ratio : box.width), height: h ?? (w ? w * ratio : box.height) };

    return {
      rect: { x: 0, y: 0, ...size },
      source: "viewBox",
      label: `${short(box.x)} ${short(box.y)} ${short(box.width)} ${short(box.height)} · from viewBox`,
    };
  }

  if (w && h) {
    return {
      rect: { x: 0, y: 0, width: w, height: h },
      source: "size",
      label: `${short(w)} × ${short(h)} · from width / height`,
    };
  }

  const rect = content && content.width > 0 && content.height > 0 ? content : { x: 0, y: 0, width: 100, height: 100 };

  return { rect, source: "content", label: "estimated from content, the document declares no frame" };
}

export type View = { x: number; y: number; zoom: number };

export type Edge = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

/** viewBox after dragging one of its edges by delta (units of the document). The opposite edge stays */
export function resizeBox(box: Rect, edge: Edge, delta: Point, round: (n: number) => number): Rect {
  let [left, top, right, bottom] = [box.x, box.y, box.x + box.width, box.y + box.height];

  // smaller than one unit would be impossible to grab again
  const least = Math.min(1, box.width, box.height);

  if (edge.includes("w")) {
    left = Math.min(round(left + delta.x), right - least);
  }

  if (edge.includes("e")) {
    right = Math.max(round(right + delta.x), left + least);
  }

  if (edge.includes("n")) {
    top = Math.min(round(top + delta.y), bottom - least);
  }

  if (edge.includes("s")) {
    bottom = Math.max(round(bottom + delta.y), top + least);
  }

  return { x: left, y: top, width: right - left, height: bottom - top };
}

export type Size = { width: number; height: number };

/** The whole rect visible in the middle */
export function fitView(rect: Rect, canvas: Size, padding: number, limits: { zoomMin: number; zoomMax: number }): View {
  const available = (size: number): number => Math.max(1, size - padding * 2);

  const zoom = clampZoom(
    Math.min(available(canvas.width) / rect.width, available(canvas.height) / rect.height),
    limits,
  );

  return {
    zoom,
    x: rect.x + rect.width / 2 - canvas.width / 2 / zoom,
    y: rect.y + rect.height / 2 - canvas.height / 2 / zoom,
  };
}

/** Limits are for a frame of any size: an icon 24 needs a zoom of 20 only to be visible */
export function clampZoom(zoom: number, { zoomMin, zoomMax }: { zoomMin: number; zoomMax: number }): number {
  return Math.min(zoomMax, Math.max(zoomMin, zoom));
}

/** The point under the cursor stays under the cursor. at: pixels from the corner of the canvas */
export function zoomView(view: View, at: Point, zoom: number): View {
  return { zoom, x: view.x + at.x / view.zoom - at.x / zoom, y: view.y + at.y / view.zoom - at.y / zoom };
}

export const panView = (view: View, by: Point): View => ({
  ...view,
  x: view.x - by.x / view.zoom,
  y: view.y - by.y / view.zoom,
});

/** Distance between lines of the grid: units of the document, or more when they would be too dense */
export function gridStep(pxPerUnit: number, minimumPx = 8): number {
  let step = 1;

  while (step * pxPerUnit < minimumPx) {
    step *= step.toString().startsWith("2") ? 2.5 : 2;
  }

  return step;
}

// ---- with DOM

export type ViewportOptions = {
  zoomMin: number;
  zoomMax: number;
  zoomStep: number;
  fitPaddingPx: number;
  borderColor: string;
};

export type ViewSettings = {
  background: "checker" | "white" | "dark";
  border: boolean;
  grid: boolean;
  outside: boolean;
  currentColor: string;
};

export type Viewport = {
  /** parent of the root of the document */
  area: SVGSVGElement;
  view: () => View;
  frame: () => Frame;
  settings: () => ViewSettings;
  set: (change: Partial<ViewSettings>) => void;
  fit: () => void;
  zoomBy: (factor: number, client?: Point) => void;
  zoomTo: (zoom: number) => void;
  pan: (by: Point) => void;
  /** changes the document so that the drawing doesn't move on the screen, also when its coordinates move */
  still: (change: () => void) => void;
  /** attributes of the root could have changed */
  refresh: () => void;
  subscribe: (listener: () => void) => () => void;
  destroy: () => void;
};

export function createViewport(
  overlay: Overlay,
  root: () => SVGSVGElement | null,
  options: ViewportOptions,
  initial: ViewSettings,
): Viewport {
  const { canvas, artwork } = overlay;

  const style = document.createElement("style");

  const host = svgElement("svg", { class: "host" });

  const area = svgElement("svg", { class: "area", overflow: "visible" });

  host.append(area);

  artwork.append(style, host);

  const listeners = new Set<() => void>();

  let settings = initial;

  let view: View = { x: 0, y: 0, zoom: 1 };

  let frame: Frame = resolveFrame({ viewBox: null, width: null, height: null, content: null });

  let touched = false; // the user has moved the view, resizing of the window should not fit it again

  const size = (): Size => ({ width: canvas.clientWidth, height: canvas.clientHeight });

  function show(): void {
    const { width, height } = size();

    host.setAttribute("viewBox", `${view.x} ${view.y} ${width / view.zoom} ${height / view.zoom}`);

    overlay.redraw();

    listeners.forEach((listener) => listener());
  }

  function refresh(): void {
    const element = root();

    if (element === null) {
      return;
    }

    const [viewBox, width, height] = ["viewBox", "width", "height"].map((name) => element.getAttribute(name));

    // the box is needed only when the document doesn't say anything, reading it is not free
    const declared = resolveFrame({ viewBox, width, height, content: null });

    frame =
      declared.source === "content" ? resolveFrame({ viewBox, width, height, content: element.getBBox() }) : declared;

    // nothing declared: the root has no size which could cut anything, content is drawn 1:1
    const { width: w, height: h } = frame.source === "content" ? { width: 1, height: 1 } : frame.rect;

    // width="50%" of the root: the parent has to be bigger, x and y mean something only for a nested svg
    const part = (value: string | null): number =>
      /^\s*[\d.]+%\s*$/.test(value || "") ? parseFloat(value as string) / 100 : 1;

    const offset = (name: string): number => -(Number.parseFloat(element.getAttribute(name) || "0") || 0);

    const attributes = { x: offset("x"), y: offset("y"), width: w / part(width), height: h / part(height) };

    for (const [name, value] of Object.entries(attributes)) {
      area.setAttribute(name, String(value));
    }

    style.textContent = `
      .host { position: absolute; inset: 0; width: 100%; height: 100%; color: ${settings.currentColor}; }
      /* moving shapes would leave their handles behind. Only here: nothing is written to the document */
      .area * { animation-play-state: paused !important; animation-delay: 0s !important; }
      .area > svg {
        overflow: ${settings.outside || frame.source === "content" ? "visible" : "hidden"} !important;
      }`;

    // every <svg> has a clock of its own, stopping the outer one is not enough
    for (const svg of [element, ...element.querySelectorAll("svg")]) {
      svg.pauseAnimations();

      svg.setCurrentTime(0);
    }

    canvas.dataset.background = settings.background;

    show();
  }

  function fit(): void {
    touched = false;

    view = fitView(frame.rect, size(), options.fitPaddingPx, options);

    show();
  }

  function zoomBy(factor: number, client?: Point): void {
    // of the overlay, not of the canvas: that one can have a border
    const box = overlay.svg.getBoundingClientRect();

    const at = client ? { x: client.x - box.x, y: client.y - box.y } : { x: box.width / 2, y: box.height / 2 };

    touched = true;

    view = zoomView(view, at, clampZoom(view.zoom * factor, options));

    show();
  }

  function pan(by: Point): void {
    touched = true;

    view = panView(view, by);

    show();
  }

  function still(change: () => void): void {
    const before = root()?.getScreenCTM();

    change();

    refresh();

    const after = root()?.getScreenCTM();

    if (!before || !after || before.a === 0 || after.a === 0) {
      return;
    }

    touched = true;

    view = { ...view, zoom: view.zoom * (before.a / after.a) };

    show();

    const moved = root()?.getScreenCTM();

    if (moved) {
      pan({ x: before.e - moved.e, y: before.f - moved.f });
    }
  }

  function wheel(event: WheelEvent): void {
    event.preventDefault();

    // pinch on a trackpad comes as a wheel with ctrl
    if (event.ctrlKey || event.metaKey) {
      zoomBy(Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.01)), { x: event.clientX, y: event.clientY });
    } else {
      pan({ x: -event.deltaX, y: -event.deltaY });
    }
  }

  function draw(g: SVGGElement): void {
    const toPx = (p: Point): Point => ({ x: (p.x - view.x) * view.zoom, y: (p.y - view.y) * view.zoom });

    const { rect } = frame;

    const from = toPx(rect);

    const to = toPx({ x: rect.x + rect.width, y: rect.y + rect.height });

    if (settings.grid) {
      drawGrid(g, from, to);
    }

    if (settings.border) {
      g.append(
        svgElement("rect", {
          x: from.x,
          y: from.y,
          width: to.x - from.x,
          height: to.y - from.y,
          fill: "none",
          stroke: options.borderColor,
          "stroke-dasharray": frame.source === "content" ? "5 4" : "none",
          "data-testid": "frame",
          "data-source": frame.source,
        }),
      );

      const label = svgElement("text", {
        x: from.x,
        y: from.y - 6,
        "font-size": 11,
        fill: "#5f6368",
        "data-testid": "frame-label",
      });

      label.textContent = frame.label;

      g.append(label);
    }
  }

  /** Lines in units of the document, so with viewBox 24 there is one for every unit */
  function drawGrid(g: SVGGElement, from: Point, to: Point): void {
    const matrix = root()?.getScreenCTM();

    const inverse = matrix && invert(matrix);

    if (!matrix || !inverse) {
      return;
    }

    const box = overlay.svg.getBoundingClientRect();

    const local = (p: Point): Point => apply(inverse, { x: p.x + box.x, y: p.y + box.y });

    const { width, height } = size();

    const start = local({ x: Math.max(0, from.x), y: Math.max(0, from.y) });

    const end = local({ x: Math.min(width, to.x), y: Math.min(height, to.y) });

    const step = gridStep(matrix.a);

    let d = "";

    for (let x = Math.ceil(start.x / step) * step; x <= end.x; x += step) {
      const p = apply(matrix, { x, y: start.y });

      d += `M${p.x - box.x} ${Math.max(0, from.y)}V${Math.min(height, to.y)}`;
    }

    for (let y = Math.ceil(start.y / step) * step; y <= end.y; y += step) {
      const p = apply(matrix, { x: start.x, y });

      d += `M${Math.max(0, from.x)} ${p.y - box.y}H${Math.min(width, to.x)}`;
    }

    g.append(svgElement("path", { d, stroke: "#1a73e8", "stroke-opacity": 0.18, "data-testid": "grid" }));
  }

  canvas.addEventListener("wheel", wheel, { passive: false });

  const observer = new ResizeObserver(() => (touched ? show() : fit()));

  observer.observe(canvas);

  overlay.layer("viewport", draw);

  return {
    area,
    view: () => view,
    frame: () => frame,
    settings: () => settings,
    set: (change) => {
      settings = { ...settings, ...change };

      refresh();
    },
    fit,
    zoomBy,
    zoomTo: (zoom) => zoomBy(zoom / view.zoom),
    pan,
    still,
    refresh,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    destroy: () => {
      observer.disconnect();

      canvas.removeEventListener("wheel", wheel);

      host.remove();

      style.remove();
    },
  };
}
