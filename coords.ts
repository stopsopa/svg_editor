/**
 * Page script of coords.html - case study of coords.lib.ts (PLAN.md section 4.4).
 *
 * The page is built from one building block, a "stage": a small svg with a two point line placed inside
 * given chain of transforms, an overlay with anchor dots drawn through coords.lib.ts, and live readouts
 * (the d attribute, measured distance between each dot and the real line end, ...).
 * A stage can run in two modes:
 *   fixed - everything goes through coords.lib.ts
 *   naive - chosen aspect(s) are done the wrong, "obvious" way, to show and MEASURE the error
 * The naive implementations live only here, never in coords.lib.ts.
 *
 * Sections of the page:
 *   1. playground    - one stage with sliders for the transform of the group and zoom
 *   2. error gallery - one card per error E1..E8: description, stage with naive / fixed switch, "play" demo
 *   3. fixtures      - the same line under many kinds of transforms, used by coords.e2e.ts
 *
 * How positions are measured (the oracle): a tiny circle ("marker") sits at each line end inside the same
 * group as the line. Its getBoundingClientRect() is calculated by the layout of the browser,
 * not by getScreenCTM() which is the API under test.
 */
import { boot, el } from "./common.ts";
import type { Config } from "./config.ts";
import {
  formatLocal,
  hitTest,
  isEditableOnCanvas,
  localToScreen,
  screenMatrix,
  screenToLocal,
  snapInScreen,
} from "./coords.lib.ts";
import { angleDeg, distance, snapAngle } from "./geometry.lib.ts";
import type { Point } from "./geometry.lib.ts";

const SVG = "http://www.w3.org/2000/svg";

// what can be done the naive way
type Aspect = "position" | "drag" | "hit" | "snap" | "guard" | "round";

type Mode = "fixed" | "naive";

type StageOptions = {
  // prefix of data-testid of everything in the stage
  id: string;
  width: number;
  height: number;
  viewBox?: string;
  preserveAspectRatio?: string;
  // transforms of nested groups around the line, outer first
  wrappers: string[];
  // transform on the path itself
  own?: string;
  // line is placed inside <defs> (not rendered)
  inDefs?: boolean;
  points: [Point, Point];
  // aspects done the naive way when mode is "naive"
  naive: Aspect[];
  mode?: Mode;
};

type Stage = {
  root: HTMLElement;
  setMode: (mode: Mode) => void;
  reset: () => void;
  simulateDrag: (index: number, dx: number, dy: number, shift: boolean, durationMs: number) => Promise<void>;
};

function svgEl(tag: string, attributes: Record<string, string> = {}): SVGElement {
  const node = document.createElementNS(SVG, tag);

  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }

  return node;
}

function centerOf(element: Element): Point {
  const rect = element.getBoundingClientRect();

  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/**
 * Builds a stage and appends it to host. It has to be in the document before the first render:
 * an element which is not connected has no screen position.
 */
function createStage(options: StageOptions, config: Config, host: HTMLElement): Stage {
  const { id } = options;

  const precision = config.precision;

  const tolerance = config.overlay.hitTolerancePx;

  let mode: Mode = options.mode || "fixed";

  // coordinates as text, exactly as they are written to the file
  let text: [string, string][] = [];

  let selected = -1;

  let drag: { index: number; startPointer: Point; startLocal: Point; offset: Point } | null = null;

  const artwork = svgEl("svg", {
    class: "stage-artwork",
    width: String(options.width),
    height: String(options.height),
    "data-testid": `${id}-artwork`,
  }) as SVGSVGElement;

  if (options.viewBox) {
    artwork.setAttribute("viewBox", options.viewBox);
  }

  if (options.preserveAspectRatio) {
    artwork.setAttribute("preserveAspectRatio", options.preserveAspectRatio);
  }

  let parent: SVGElement = artwork;

  if (options.inDefs) {
    const defs = svgEl("defs");

    parent.append(defs);

    parent = defs;
  }

  for (const transform of options.wrappers) {
    const group = svgEl("g", { transform });

    parent.append(group);

    parent = group;
  }

  const path = svgEl("path", {
    fill: "none",
    stroke: "#202124",
    "stroke-width": "2",
    "vector-effect": "non-scaling-stroke",
    "data-testid": `${id}-path`,
  }) as SVGPathElement;

  if (options.own) {
    path.setAttribute("transform", options.own);
  }

  // markers share the coordinate system of the path: same parent, same own transform
  const markers = [0, 1].map((index) => {
    const marker = svgEl("circle", { r: "0.0001", fill: "none", "data-testid": `${id}-marker-${index}` });

    if (options.own) {
      marker.setAttribute("transform", options.own);
    }

    return marker;
  });

  parent.append(path, ...markers);

  const overlay = svgEl("svg", {
    class: "stage-overlay",
    width: String(options.width),
    height: String(options.height),
    "data-testid": `${id}-overlay`,
  });

  const cursor = el("div", { class: "stage-cursor", hidden: "" });

  const canvas = el("div", { class: "stage-canvas", "data-testid": `${id}-canvas` }, [artwork, overlay, cursor]);

  canvas.style.width = `${options.width}px`;

  canvas.style.height = `${options.height}px`;

  const dText = el("code", { class: "stage-d", "data-testid": `${id}-d` });

  const readouts: Record<string, HTMLElement> = {};

  function readout(name: string, label: string): HTMLElement {
    const value = el("span", { "data-testid": `${id}-${name}` }, ["-"]);

    readouts[name] = value;

    return el("div", { class: "stage-readout" }, [`${label}: `, value]);
  }

  const modeButton = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `${id}-mode` });

  const resetButton = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `${id}-reset` }, ["reset"]);

  const root = el("div", { class: "stage", "data-testid": id, "data-mode": mode }, [
    canvas,
    el("div", { class: "stage-info" }, [
      el("div", { class: "gcp-css stage-buttons" }, [modeButton, resetButton]),
      el("div", { class: "stage-readout" }, ["d: ", dText]),
      readout("status", "status"),
      readout("error", "dot away from the line end (px)"),
      readout("cursor-error", "line end away from the cursor after drag (px)"),
      readout("selected", "selected anchor"),
      readout("angle", "angle of the line on screen (deg)"),
    ]),
  ]);

  function isNaive(aspect: Aspect): boolean {
    return mode === "naive" && options.naive.includes(aspect);
  }

  function points(): Point[] {
    return text.map(([x, y]) => ({ x: Number(x), y: Number(y) }));
  }

  // where the dot of a local point is drawn, in client pixels
  function dotScreen(local: Point): Point | null {
    if (isNaive("position")) {
      const rect = artwork.getBoundingClientRect();

      return { x: rect.left + local.x, y: rect.top + local.y };
    }

    if (isNaive("guard")) {
      const ctm = path.getScreenCTM();

      if (ctm === null) {
        return null;
      }

      const p = new DOMPoint(local.x, local.y).matrixTransform(ctm);

      return { x: p.x, y: p.y };
    }

    return localToScreen(path, local);
  }

  function editable(): boolean {
    if (isNaive("guard")) {
      return true;
    }

    return isEditableOnCanvas(path);
  }

  function render(): void {
    const current = points();

    const d = `M${text[0][0]} ${text[0][1]} L${text[1][0]} ${text[1][1]}`;

    path.setAttribute("d", d);

    for (const [index, marker] of markers.entries()) {
      marker.setAttribute("cx", String(current[index].x));

      marker.setAttribute("cy", String(current[index].y));
    }

    const initial = options.points;

    const tokens = [
      ["M", String(initial[0].x), text[0][0]],
      [" ", String(initial[0].y), text[0][1]],
      [" L", String(initial[1].x), text[1][0]],
      [" ", String(initial[1].y), text[1][1]],
    ];

    dText.replaceChildren(
      ...tokens.flatMap(([prefix, before, now]) => [
        prefix,
        before === now ? now : el("mark", { class: "stage-changed" }, [now]),
      ]),
    );

    const canEdit = editable();

    readouts.status.textContent = canEdit ? "editable" : "not editable on canvas";

    const overlayRect = overlay.getBoundingClientRect();

    const dots: SVGElement[] = [];

    let worst = 0;

    let measured = false;

    if (canEdit) {
      for (const [index, local] of current.entries()) {
        const screen = dotScreen(local);

        if (screen !== null && Number.isFinite(screen.x) && Number.isFinite(screen.y)) {
          dots.push(
            svgEl("circle", {
              class: index === selected ? "stage-anchor stage-anchor-selected" : "stage-anchor",
              cx: String(screen.x - overlayRect.left),
              cy: String(screen.y - overlayRect.top),
              r: String(config.overlay.anchorSizePx / 2),
              "data-testid": `${id}-anchor-${index}`,
            }),
          );

          if (!options.inDefs) {
            worst = Math.max(worst, distance(screen, centerOf(markers[index])));

            measured = true;
          }
        }
      }
    }

    overlay.replaceChildren(...dots);

    readouts.error.textContent = measured ? worst.toFixed(2) : "-";

    readouts.selected.textContent = selected === -1 ? "none" : String(selected);

    if (options.inDefs) {
      readouts.angle.textContent = "-";
    } else {
      readouts.angle.textContent = angleDeg(centerOf(markers[0]), centerOf(markers[1])).toFixed(2);
    }

    root.setAttribute("data-mode", mode);

    modeButton.textContent = mode === "fixed" ? "mode: fixed (click for naive)" : "mode: NAIVE (click for fixed)";
  }

  function reset(): void {
    text = options.points.map((point) => [String(point.x), String(point.y)]) as [string, string][];

    selected = -1;

    drag = null;

    readouts["cursor-error"].textContent = "-";

    render();
  }

  // which anchor is under the pointer
  function hit(pointer: Point): number {
    if (isNaive("hit")) {
      const rect = artwork.getBoundingClientRect();

      const raw = { x: pointer.x - rect.left, y: pointer.y - rect.top };

      return points().findIndex((local) => distance(local, raw) <= tolerance);
    }

    const matrix = screenMatrix(path);

    if (matrix === null) {
      return -1;
    }

    return hitTest(matrix, points(), pointer, tolerance);
  }

  function format(value: number): string {
    if (isNaive("round") || isNaive("guard")) {
      return String(value);
    }

    const matrix = screenMatrix(path);

    if (matrix === null) {
      return String(value);
    }

    return formatLocal(matrix, value, precision);
  }

  function dragStart(index: number, pointer: Point): void {
    const local = points()[index];

    const screen = dotScreen(local);

    const offset = screen === null ? { x: 0, y: 0 } : { x: pointer.x - screen.x, y: pointer.y - screen.y };

    drag = { index, startPointer: pointer, startLocal: local, offset };

    selected = index;

    render();
  }

  function dragMove(pointer: Point, shift: boolean): void {
    if (drag === null) {
      return;
    }

    const target = { x: pointer.x - drag.offset.x, y: pointer.y - drag.offset.y };

    const other = points()[drag.index === 0 ? 1 : 0];

    let local: Point | null = null;

    if (isNaive("drag")) {
      // screen pixels added to local numbers as if they were the same thing
      local = {
        x: drag.startLocal.x + (pointer.x - drag.startPointer.x),
        y: drag.startLocal.y + (pointer.y - drag.startPointer.y),
      };
    } else if (isNaive("guard")) {
      // inverse calculated by the textbook formula, with no check if the matrix can be inverted:
      // for scale(0) the determinant is 0 and the division gives NaN
      const ctm = path.getScreenCTM();

      if (ctm !== null) {
        const det = ctm.a * ctm.d - ctm.b * ctm.c;

        const sx = target.x - ctm.e;

        const sy = target.y - ctm.f;

        local = { x: (ctm.d * sx - ctm.c * sy) / det, y: (ctm.a * sy - ctm.b * sx) / det };
      }
    } else if (shift && isNaive("snap")) {
      // snapping done in local space: 45 degrees there is not 45 degrees on screen
      const converted = screenToLocal(path, target);

      local = converted === null ? null : snapAngle(other, converted, config.snap.angleDeg);
    } else if (shift) {
      const matrix = screenMatrix(path);

      local = matrix === null ? null : snapInScreen(matrix, other, target, config.snap.angleDeg);
    } else {
      local = screenToLocal(path, target);
    }

    if (local === null) {
      // cannot be converted: nothing is written
      return;
    }

    text[drag.index] = [format(local.x), format(local.y)];

    render();

    if (!options.inDefs) {
      readouts["cursor-error"].textContent = distance(centerOf(markers[drag.index]), target).toFixed(2);
    }
  }

  function dragEnd(): void {
    drag = null;
  }

  canvas.addEventListener("pointerdown", (event) => {
    const pointer = { x: event.clientX, y: event.clientY };

    const index = hit(pointer);

    selected = index;

    if (index === -1) {
      render();

      return;
    }

    canvas.setPointerCapture(event.pointerId);

    dragStart(index, pointer);
  });

  canvas.addEventListener("pointermove", (event) => {
    dragMove({ x: event.clientX, y: event.clientY }, event.shiftKey);
  });

  canvas.addEventListener("pointerup", () => dragEnd());

  canvas.addEventListener("pointercancel", () => dragEnd());

  modeButton.addEventListener("click", () => {
    mode = mode === "fixed" ? "naive" : "fixed";

    reset();
  });

  resetButton.addEventListener("click", () => reset());

  /**
   * Programmatic drag through the same code as a real one, with a fake cursor shown on the stage.
   * Starts at the real line end (or at the centre of the stage when there is none).
   */
  async function simulateDrag(index: number, dx: number, dy: number, shift: boolean, durationMs: number): Promise<void> {
    const rect = canvas.getBoundingClientRect();

    let start = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };

    if (!options.inDefs && isEditableOnCanvas(path)) {
      start = centerOf(markers[index]);
    }

    function place(pointer: Point): void {
      cursor.style.left = `${pointer.x - rect.left}px`;

      cursor.style.top = `${pointer.y - rect.top}px`;
    }

    cursor.removeAttribute("hidden");

    place(start);

    dragStart(index, start);

    // the drag starts exactly on the line end, whatever the dot says
    if (drag !== null) {
      drag.offset = { x: 0, y: 0 };
    }

    const steps = Math.max(1, Math.round(durationMs / 16));

    for (let step = 1; step <= steps; step += 1) {
      const pointer = { x: start.x + (dx * step) / steps, y: start.y + (dy * step) / steps };

      place(pointer);

      dragMove(pointer, shift);

      if (durationMs > 0) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    }

    dragEnd();
  }

  host.append(root);

  reset();

  return {
    root,
    setMode: (next) => {
      mode = next;

      reset();
    },
    reset,
    simulateDrag,
  };
}

type Card = {
  id: string;
  title: string;
  text: string;
  tryIt: string;
  stage: Omit<StageOptions, "id">;
  demo: { index: number; dx: number; dy: number; shift: boolean };
};

const planGroup = "translate(100,50) scale(2)";

const planPoints: [Point, Point] = [
  { x: 10, y: 10 },
  { x: 50, y: 10 },
];

const cards: Card[] = [
  {
    id: "E1",
    title: "handles in the wrong place",
    text: "The file says the line starts at 10,10. The group doubles and shifts it, so it is drawn at 120,70. An editor that draws the anchor dot at the numbers from the file puts it far from the line.",
    tryIt: "Switch to naive: the dots jump away from the line ends. The readout shows how many pixels.",
    stage: { width: 360, height: 160, wrappers: [planGroup], points: planPoints, naive: ["position"] },
    demo: { index: 1, dx: 30, dy: 20, shift: false },
  },
  {
    id: "E2",
    title: "drag by the wrong distance",
    text: "The mouse moves 30 pixels. A naive editor adds 30 to the number in the file. The group doubles it, so the point moves 60 pixels and runs away from the cursor.",
    tryIt: "In naive mode drag the right end: the line end outruns the cursor.",
    stage: { width: 360, height: 160, wrappers: [planGroup], points: planPoints, naive: ["drag"] },
    demo: { index: 1, dx: 30, dy: 0, shift: false },
  },
  {
    id: "E3",
    title: "drag in the wrong direction",
    text: "The group is rotated by 90 degrees. Adding the horizontal mouse movement to x in the file moves the point vertically on screen.",
    tryIt: "In naive mode drag an end to the right: it slides down instead.",
    stage: {
      width: 360,
      height: 200,
      wrappers: ["translate(180,100) rotate(90)"],
      points: [
        { x: -50, y: 0 },
        { x: 50, y: 0 },
      ],
      naive: ["drag"],
    },
    demo: { index: 1, dx: 40, dy: 0, shift: false },
  },
  {
    id: "E4",
    title: "hit test never matches",
    text: "The click is in screen pixels (120,70), the anchor is stored in local units (10,10). Compared directly they never meet, so the anchor cannot be picked.",
    tryIt: "In naive mode click a line end: nothing gets selected.",
    stage: { width: 360, height: 160, wrappers: [planGroup], points: planPoints, naive: ["hit"] },
    demo: { index: 1, dx: 20, dy: 20, shift: false },
  },
  {
    id: "E5",
    title: "wrong snap angle",
    text: "Shift + drag snaps the line to 45 degree steps. Inside a group stretched three times horizontally, 45 degrees calculated in the numbers of the file is a much flatter angle on screen.",
    tryIt: "Hold shift and drag an end. In naive mode the angle readout is not a multiple of 45.",
    stage: {
      width: 360,
      height: 200,
      wrappers: ["translate(40,40) scale(3,1)"],
      points: [
        { x: 10, y: 10 },
        { x: 60, y: 40 },
      ],
      naive: ["snap"],
    },
    demo: { index: 1, dx: 30, dy: 60, shift: true },
  },
  {
    id: "E6",
    title: "zero scale",
    text: "A group with scale(0) squeezes everything into one point. There is no way back from a screen position to local numbers. Without a check the conversion gives NaN, and NaN gets written into the file.",
    tryIt: 'Press "play": in naive mode d fills with NaN. Fixed mode says the element is not editable and writes nothing.',
    stage: { width: 360, height: 120, wrappers: ["translate(100,50) scale(0)"], points: planPoints, naive: ["guard"] },
    demo: { index: 1, dx: 30, dy: 0, shift: false },
  },
  {
    id: "E7",
    title: "float noise",
    text: "Converting back from screen pixels gives numbers like 23.333333333333332. Written as they are they bloat the file. Values are rounded to a precision derived from how big one unit is on screen.",
    tryIt: "Drag an end. In naive mode d gets long tails of digits.",
    stage: { width: 360, height: 160, wrappers: ["translate(30,30) scale(3)"], points: planPoints, naive: ["round"] },
    demo: { index: 1, dx: 31, dy: 17, shift: false },
  },
  {
    id: "E8",
    title: "element not rendered",
    text: "This line sits inside <defs>: it is a definition, drawn nowhere. It has no position on screen, so there is nothing to put handles on.",
    tryIt: "In naive mode dots appear for a line that is not there. Fixed mode reports it as not editable.",
    stage: { width: 360, height: 120, wrappers: [planGroup], points: planPoints, inDefs: true, naive: ["guard"] },
    demo: { index: 1, dx: 30, dy: 0, shift: false },
  },
];

const fixturePoints: [Point, Point] = [
  { x: 20, y: 30 },
  { x: 80, y: 60 },
];

// the same line under many kinds of transforms: coords.e2e.ts measures every one of them
const fixtures: { id: string; label: string; stage: Omit<StageOptions, "id" | "naive" | "points"> }[] = [
  { id: "fx-plain", label: "plain svg, no transform", stage: { width: 300, height: 180, wrappers: [] } },
  { id: "fx-translate", label: "translate", stage: { width: 300, height: 180, wrappers: ["translate(60,40)"] } },
  { id: "fx-scale", label: "scale", stage: { width: 300, height: 180, wrappers: ["scale(2)"] } },
  { id: "fx-uneven", label: "uneven scale", stage: { width: 300, height: 180, wrappers: ["scale(3,1.5)"] } },
  { id: "fx-rotate", label: "rotate", stage: { width: 300, height: 180, wrappers: ["translate(150,20) rotate(40)"] } },
  { id: "fx-skew", label: "skewX", stage: { width: 300, height: 180, wrappers: ["translate(20,20) skewX(30)"] } },
  {
    id: "fx-nested",
    label: "nested groups",
    stage: { width: 300, height: 180, wrappers: ["translate(40,20)", "scale(1.5)", "rotate(15)", "translate(10,-5)"] },
  },
  { id: "fx-own", label: "own transform on the path", stage: { width: 300, height: 180, wrappers: ["translate(30,10)"], own: "scale(2) rotate(10)" } },
  { id: "fx-viewbox", label: "viewBox different from size", stage: { width: 300, height: 180, viewBox: "0 0 150 90", wrappers: [] } },
  {
    id: "fx-aspect",
    label: "preserveAspectRatio xMaxYMid slice",
    stage: { width: 300, height: 180, viewBox: "0 0 100 100", preserveAspectRatio: "xMaxYMid slice", wrappers: [] },
  },
  { id: "fx-origin", label: "viewBox not starting at 0 0", stage: { width: 300, height: 180, viewBox: "-50 -20 200 120", wrappers: [] } },
  { id: "fx-zoom", label: "zoomed in 4x", stage: { width: 300, height: 180, viewBox: "10 20 75 45", wrappers: [] } },
];

boot("coords", (config: Config) => {
  // ---- playground -------------------------------------------------------------------------------------
  const playgroundHost = document.querySelector('[data-testid="playground"]') as HTMLElement;

  const controls: { name: string; label: string; min: number; max: number; step: number; value: number }[] = [
    { name: "tx", label: "translate x", min: 0, max: 200, step: 1, value: 100 },
    { name: "ty", label: "translate y", min: 0, max: 150, step: 1, value: 50 },
    { name: "sx", label: "scale x", min: 0.2, max: 4, step: 0.1, value: 2 },
    { name: "sy", label: "scale y", min: 0.2, max: 4, step: 0.1, value: 2 },
    { name: "rotate", label: "rotate", min: -180, max: 180, step: 1, value: 0 },
    { name: "skew", label: "skewX", min: -60, max: 60, step: 1, value: 0 },
    { name: "zoom", label: "zoom", min: 0.5, max: 4, step: 0.1, value: 1 },
  ];

  const inputs: Record<string, HTMLInputElement> = {};

  const stageHost = el("div", { "data-testid": "playground-stage" });

  const mouseReadout = el("div", { class: "stage-readout", "data-testid": "playground-mouse" }, ["move the mouse over the picture"]);

  const matrixReadout = el("div", { class: "stage-readout", "data-testid": "playground-matrix" });

  function buildPlayground(): void {
    const v: Record<string, number> = {};

    for (const control of controls) {
      v[control.name] = Number(inputs[control.name].value);
    }

    stageHost.replaceChildren();

    const width = 480;

    const height = 280;

    const stage = createStage(
      {
        id: "pg",
        width,
        height,
        viewBox: `0 0 ${width / v.zoom} ${height / v.zoom}`,
        wrappers: [`translate(${v.tx},${v.ty}) rotate(${v.rotate}) skewX(${v.skew}) scale(${v.sx},${v.sy})`],
        points: planPoints,
        naive: ["position", "drag", "hit"],
      },
      config,
      stageHost,
    );

    const path = stage.root.querySelector('[data-testid="pg-path"]') as SVGPathElement;

    const matrix = screenMatrix(path);

    matrixReadout.textContent =
      matrix === null
        ? "matrix: none"
        : `local → screen matrix: a ${matrix.a.toFixed(3)}  b ${matrix.b.toFixed(3)}  c ${matrix.c.toFixed(3)}  d ${matrix.d.toFixed(3)}  e ${matrix.e.toFixed(1)}  f ${matrix.f.toFixed(1)}`;

    stage.root.addEventListener("pointermove", (event) => {
      const local = screenToLocal(path, { x: event.clientX, y: event.clientY });

      mouseReadout.textContent =
        local === null
          ? "mouse: cannot be converted"
          : `mouse on screen: ${event.clientX.toFixed(0)}, ${event.clientY.toFixed(0)}   →   in the numbers of the file: ${local.x.toFixed(2)}, ${local.y.toFixed(2)}`;
    });
  }

  const sliders = controls.map((control) => {
    const input = el("input", {
      type: "range",
      min: String(control.min),
      max: String(control.max),
      step: String(control.step),
      value: String(control.value),
      id: `pg-${control.name}`,
      "data-testid": `pg-${control.name}`,
    }) as HTMLInputElement;

    inputs[control.name] = input;

    const value = el("span", {}, [String(control.value)]);

    input.addEventListener("input", () => {
      value.textContent = input.value;

      buildPlayground();
    });

    return el("label", { class: "playground-slider", for: `pg-${control.name}` }, [control.label, input, value]);
  });

  playgroundHost.replaceChildren(el("div", { class: "playground-sliders" }, sliders), stageHost, mouseReadout, matrixReadout);

  buildPlayground();

  // ---- error gallery ----------------------------------------------------------------------------------
  const gallery = document.querySelector('[data-testid="gallery"]') as HTMLElement;

  for (const card of cards) {
    const stageSlot = el("div");

    const article = el("article", { class: "gallery-card", id: card.id, "data-testid": `card-${card.id}` }, [
      el("h3", {}, [`${card.id} · ${card.title}`]),
      el("p", {}, [card.text]),
      el("p", { class: "gallery-try" }, [card.tryIt]),
      stageSlot,
    ]);

    gallery.append(article);

    const stage = createStage({ ...card.stage, id: card.id }, config, stageSlot);

    const play = el("button", { type: "button", class: "gcp-small", "data-testid": `${card.id}-play` }, ["▶ play: naive, then fixed"]);

    let playing = false;

    async function replay(durationMs: number): Promise<void> {
      if (playing) {
        return;
      }

      playing = true;

      for (const mode of ["naive", "fixed"] as Mode[]) {
        stage.setMode(mode);

        await stage.simulateDrag(card.demo.index, card.demo.dx, card.demo.dy, card.demo.shift, durationMs);

        if (durationMs > 0 && mode === "naive") {
          await new Promise((resolve) => setTimeout(resolve, 900));
        }
      }

      playing = false;
    }

    play.addEventListener("click", () => replay(1200));

    // the same simulated drag without animation, in the current mode: used by tests
    const nudge = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `${card.id}-nudge` }, [
      `move the end by ${card.demo.dx},${card.demo.dy} px${card.demo.shift ? " with shift" : ""}`,
    ]);

    nudge.addEventListener("click", () => {
      stage.reset();

      stage.simulateDrag(card.demo.index, card.demo.dx, card.demo.dy, card.demo.shift, 0);
    });

    stageSlot.before(el("div", { class: "gcp-css stage-buttons" }, [play, nudge]));
  }

  // ---- fixtures ---------------------------------------------------------------------------------------
  const fixtureHost = document.querySelector('[data-testid="fixtures"]') as HTMLElement;

  for (const fixture of fixtures) {
    const article = el("article", { class: "gallery-card", "data-testid": `fixture-${fixture.id}` }, [el("h3", {}, [fixture.label])]);

    fixtureHost.append(article);

    createStage({ ...fixture.stage, id: fixture.id, points: fixturePoints, naive: ["position", "drag", "hit"] }, config, article);
  }
});
