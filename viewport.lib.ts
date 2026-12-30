/**
 * Viewport: keeps apart two things which are loosely both called "canvas" (PLAN.md section 4.9):
 *
 *   document frame - the drawing area the svg itself declares: viewBox, width, height on its root.
 *                    Part of the svg: changing it changes the file.
 *   view           - how the editor shows that drawing right now: zoom, pan, background.
 *                    Editor only: never written to the file, not in undo.
 *
 * How it is built: three nested <svg> elements, only the innermost belongs to the user.
 *   host  (editor)  fills the canvas; zoom and pan change only its viewBox
 *   frame (editor)  carries the box of the document frame as its x / y / width / height attributes
 *   root  (user)    the live tree; it fills the frame element the way it would fill the place a page gives it
 * The user's element is never altered for viewing. (Sizing it from a style sheet does not work: browsers
 * ignore css width / height on a nested svg, so the box is carried by the editor's own frame element.)
 *
 * Where the frame is. Real files declare it differently, so it is resolved in this order and the result
 * always says which rule was used:
 *   1. absolute width and height on the root  -> that size ("size")
 *   2. viewBox                                -> size of the viewBox, 1 unit = 1 unit of the host ("viewBox")
 *   3. neither (or only percentages)          -> box of the content, shown as an estimate ("content")
 * When both width / height and viewBox are present the browser draws the viewBox inside the width x height
 * box (preserveAspectRatio decides how): the frame is that box, exactly as a browser would allocate it.
 *
 * Two layers:
 *   pure core  - parsing of viewBox and lengths, frame resolution, zoom / pan / fit maths. Tested in node.
 *   controller - mountViewport(): the host svg, wheel zoom and pan, frame for drawing. Tested by viewport.e2e.ts
 */
import type { Point } from "./geometry.lib.ts";

export type Rect = { x: number; y: number; width: number; height: number };

export type FrameSource = "size" | "viewBox" | "content";

export type Frame = {
  // size of the box of the user's root inside the host, in host units
  width: number;
  height: number;
  // offset of that box: 0,0 unless the frame is estimated from content which does not start there
  x: number;
  y: number;
  source: FrameSource;
};

export type View = {
  // screen pixels per host unit
  zoom: number;
  // host coordinates shown in the top left corner of the canvas
  x: number;
  y: number;
};

export type ZoomLimits = { zoomMin: number; zoomMax: number };

// ---------------------------------------------------------------------------------------------------------
// pure core
// ---------------------------------------------------------------------------------------------------------

/**
 * "0 0 24 24" or "0,0,24,24" -> rect. null when it is not four numbers or the size is not positive.
 */
export function parseViewBox(value: string | null): Rect | null {
  if (value === null) {
    return null;
  }

  const parts = value
    .trim()
    .split(/[\s,]+/)
    .filter((part) => part !== "");

  if (parts.length !== 4) {
    return null;
  }

  const [x, y, width, height] = parts.map(Number);

  if ([x, y, width, height].some((part) => !Number.isFinite(part)) || width <= 0 || height <= 0) {
    return null;
  }

  return { x, y, width, height };
}

// css pixels per unit, as browsers define them
const UNITS: Record<string, number> = { "": 1, px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 };

/**
 * Absolute length in pixels: "24", "24px", "10mm", "1in"... null for percentages, font relative units
 * (em, ex, rem...) and garbage - those give the document no size of its own.
 */
export function parseLength(value: string | null): number | null {
  if (value === null) {
    return null;
  }

  const match = value.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([a-zA-Z%]*)$/);

  if (match === null) {
    return null;
  }

  const unit = match[2].toLowerCase();

  if (!(unit in UNITS)) {
    return null;
  }

  const pixels = Number(match[1]) * UNITS[unit];

  return pixels > 0 && Number.isFinite(pixels) ? pixels : null;
}

/**
 * Where the drawing area of the document is. content: box of everything drawn, used when nothing is declared.
 */
export function resolveFrame(attributes: { viewBox: string | null; width: string | null; height: string | null }, content: Rect | null): Frame {
  const width = parseLength(attributes.width);

  const height = parseLength(attributes.height);

  const viewBox = parseViewBox(attributes.viewBox);

  if (width !== null && height !== null) {
    return { x: 0, y: 0, width, height, source: "size" };
  }

  if (viewBox !== null) {
    // one of the two sizes may be declared alone: the other follows the proportions of the viewBox
    if (width !== null) {
      return { x: 0, y: 0, width, height: (width * viewBox.height) / viewBox.width, source: "viewBox" };
    }

    if (height !== null) {
      return { x: 0, y: 0, width: (height * viewBox.width) / viewBox.height, height, source: "viewBox" };
    }

    return { x: 0, y: 0, width: viewBox.width, height: viewBox.height, source: "viewBox" };
  }

  if (content !== null && content.width > 0 && content.height > 0) {
    return { x: content.x, y: content.y, width: content.width, height: content.height, source: "content" };
  }

  // an empty document which declares nothing: a nominal box so there is something to show
  return { x: 0, y: 0, width: 100, height: 100, source: "content" };
}

export function frameLabel(frame: Frame, attributes: { viewBox: string | null }): string {
  const size = `${Number(frame.width.toFixed(2))} × ${Number(frame.height.toFixed(2))}`;

  if (frame.source === "size") {
    return `${size} · from width / height`;
  }

  if (frame.source === "viewBox") {
    return `${(attributes.viewBox || "").trim().replace(/[\s,]+/g, " ")} · from viewBox`;
  }

  return `${size} · estimated from content, the svg declares no frame`;
}

/**
 * viewBox of the host svg showing given view in a canvas of given pixel size.
 */
export function hostViewBox(view: View, canvas: { width: number; height: number }): string {
  const round = (value: number): number => Number(value.toFixed(6));

  return `${round(view.x)} ${round(view.y)} ${round(canvas.width / view.zoom)} ${round(canvas.height / view.zoom)}`;
}

export function clampZoom(zoom: number, limits: ZoomLimits): number {
  return Math.min(limits.zoomMax, Math.max(limits.zoomMin, zoom));
}

/**
 * Zooms by factor keeping the point of the drawing under given canvas pixel where it is.
 */
export function zoomAt(view: View, factor: number, at: Point, limits: ZoomLimits): View {
  const zoom = clampZoom(view.zoom * factor, limits);

  // host coordinates under the pixel before the zoom, they have to stay under it
  const hx = view.x + at.x / view.zoom;

  const hy = view.y + at.y / view.zoom;

  return { zoom, x: hx - at.x / zoom, y: hy - at.y / zoom };
}

/**
 * Moves the view by a number of screen pixels (dragging the drawing right moves the view left).
 */
export function panBy(view: View, dx: number, dy: number): View {
  return { zoom: view.zoom, x: view.x - dx / view.zoom, y: view.y - dy / view.zoom };
}

/**
 * View showing the whole frame centred in the canvas, with padding in pixels around it.
 */
export function fitView(frame: Frame, canvas: { width: number; height: number }, paddingPx: number, limits: ZoomLimits): View {
  const availableWidth = Math.max(1, canvas.width - 2 * paddingPx);

  const availableHeight = Math.max(1, canvas.height - 2 * paddingPx);

  const zoom = clampZoom(Math.min(availableWidth / frame.width, availableHeight / frame.height), limits);

  return {
    zoom,
    x: frame.x - (canvas.width / zoom - frame.width) / 2,
    y: frame.y - (canvas.height / zoom - frame.height) / 2,
  };
}

// ---------------------------------------------------------------------------------------------------------
// controller (browser)
// ---------------------------------------------------------------------------------------------------------

const SVG = "http://www.w3.org/2000/svg";

const BASE_STYLE = ":host { display: block; width: 100%; height: 100%; }\nsvg[data-viewport-host] { display: block; width: 100%; height: 100%; overflow: hidden; }";

export type ViewportOptions = ZoomLimits & {
  zoomStep: number;
  fitPaddingPx: number;
  // content outside of the frame is shown (dimmed) instead of cut off
  showOutsideFrame: boolean;
};

export type Viewport = {
  // editor owned outer svg, fills the canvas
  host: SVGSVGElement;
  // editor owned svg carrying the frame box: give it to createDocument() as the place for the live tree
  mount: SVGSVGElement;
  view: () => View;
  setView: (view: View) => void;
  zoomBy: (factor: number, at?: Point) => void;
  fit: () => void;
  // frame of the current document, null when there is no document
  frame: () => Frame | null;
  // call after the document changed: the frame is resolved again and the root is sized by it
  refresh: () => void;
  // corners of the frame in client pixels (top left, top right, bottom right, bottom left), for the overlay
  frameCorners: () => Point[] | null;
  setShowOutside: (show: boolean) => void;
  // called after the view or the frame changed (the overlay has to be redrawn: drift)
  subscribe: (listener: () => void) => () => void;
  destroy: () => void;
};

/**
 * Creates the host svg inside the shadow root of the artwork and wires zoom / pan of the canvas:
 *   ctrl or cmd + wheel (and pinch on a trackpad) : zoom at the cursor
 *   wheel                                          : pan
 * canvas: the positioned box shared by artwork and overlay.
 */
export function mountViewport(canvas: HTMLElement, shadow: ShadowRoot, options: ViewportOptions): Viewport {
  const host = document.createElementNS(SVG, "svg") as SVGSVGElement;

  host.setAttribute("data-viewport-host", "");

  const wrapper = document.createElementNS(SVG, "svg") as SVGSVGElement;

  wrapper.setAttribute("data-viewport-frame", "");

  host.append(wrapper);

  // editor's own style sheet: lives in the shadow root next to the host, never inside the live tree
  const style = document.createElement("style");

  style.textContent = BASE_STYLE;

  shadow.append(style, host);

  const listeners = new Set<() => void>();

  let view: View = { zoom: 1, x: 0, y: 0 };

  let frame: Frame | null = null;

  let showOutside = options.showOutsideFrame;

  // inner size of the canvas (without its border): the area the host svg fills
  function size(): { width: number; height: number } {
    return { width: Math.max(1, canvas.clientWidth), height: Math.max(1, canvas.clientHeight) };
  }

  function root(): SVGSVGElement | null {
    const first = wrapper.firstElementChild;

    return first !== null && first.localName === "svg" ? (first as SVGSVGElement) : null;
  }

  // size and place of the document inside the host: carried by the editor's frame element
  function applyStyle(): void {
    if (frame === null) {
      return;
    }

    // an estimated frame has no declared box: the element spans from the origin to the far corner of the
    // content and cuts nothing
    const estimated = frame.source === "content";

    wrapper.setAttribute("x", "0");

    wrapper.setAttribute("y", "0");

    wrapper.setAttribute("width", String(estimated ? Math.max(1, frame.x + frame.width) : frame.width));

    wrapper.setAttribute("height", String(estimated ? Math.max(1, frame.y + frame.height) : frame.height));

    wrapper.setAttribute("overflow", showOutside || estimated ? "visible" : "hidden");

    // what lies outside of the user's own box is cut or shown together with the frame. Done by a rule of the
    // editor's style sheet, never by an attribute or inline style of the user's element (it would be saved)
    style.textContent = `${BASE_STYLE}\nsvg[data-viewport-frame] > svg { overflow: ${showOutside || estimated ? "visible" : "hidden"}; }`;
  }

  function applyView(): void {
    host.setAttribute("viewBox", hostViewBox(view, size()));

    for (const listener of [...listeners]) {
      listener();
    }
  }

  function refresh(): void {
    const user = root();

    if (user === null) {
      frame = null;
    } else {
      let content: Rect | null = null;

      const declared = { viewBox: user.getAttribute("viewBox"), width: user.getAttribute("width"), height: user.getAttribute("height") };

      if (parseViewBox(declared.viewBox) === null && (parseLength(declared.width) === null || parseLength(declared.height) === null)) {
        // nothing declared: measure what is drawn. The root is given room first so nothing is cut while measuring
        frame = { x: 0, y: 0, width: 100000, height: 100000, source: "content" };

        applyStyle();

        const box = user.getBBox();

        content = { x: box.x, y: box.y, width: box.width, height: box.height };
      }

      frame = resolveFrame(declared, content);
    }

    applyStyle();

    applyView();
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();

    const rect = canvas.getBoundingClientRect();

    if (event.ctrlKey || event.metaKey) {
      // a trackpad pinch arrives as wheel with ctrlKey and small deltas
      const factor = Math.exp(-event.deltaY * 0.01);

      view = zoomAt(view, factor, { x: event.clientX - rect.left - canvas.clientLeft, y: event.clientY - rect.top - canvas.clientTop }, options);
    } else {
      view = panBy(view, -event.deltaX, -event.deltaY);
    }

    applyView();
  }

  // not passive: the page must not zoom or scroll while the wheel is used over the canvas
  canvas.addEventListener("wheel", onWheel, { passive: false });

  const observer = new ResizeObserver(() => applyView());

  observer.observe(canvas);

  applyStyle();

  applyView();

  return {
    host,
    mount: wrapper,
    view: () => ({ ...view }),
    setView: (next) => {
      view = { zoom: clampZoom(next.zoom, options), x: next.x, y: next.y };

      applyView();
    },
    zoomBy: (factor, at) => {
      const canvasSize = size();

      view = zoomAt(view, factor, at === undefined ? { x: canvasSize.width / 2, y: canvasSize.height / 2 } : at, options);

      applyView();
    },
    fit: () => {
      if (frame !== null) {
        view = fitView(frame, size(), options.fitPaddingPx, options);

        applyView();
      }
    },
    frame: () => (frame === null ? null : { ...frame }),
    refresh,
    frameCorners: () => {
      if (frame === null) {
        return null;
      }

      // the host fills the canvas and its viewBox is exactly the view: a host point is at
      // (point - view origin) * zoom pixels from the corner of the canvas. No matrix of the browser is needed
      const rect = canvas.getBoundingClientRect();

      const corner = (x: number, y: number): Point => ({ x: rect.left + canvas.clientLeft + (x - view.x) * view.zoom, y: rect.top + canvas.clientTop + (y - view.y) * view.zoom });

      return [corner(frame.x, frame.y), corner(frame.x + frame.width, frame.y), corner(frame.x + frame.width, frame.y + frame.height), corner(frame.x, frame.y + frame.height)];
    },
    setShowOutside: (show) => {
      showOutside = show;

      applyStyle();

      applyView();
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    destroy: () => {
      canvas.removeEventListener("wheel", onWheel);

      observer.disconnect();

      host.remove();

      style.remove();
    },
  };
}
