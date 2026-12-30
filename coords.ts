/**
 * Case study of coords.lib.ts: explanation, playground and the error gallery.
 *
 * All live copies are one rig: a line with two draggable ends inside of a group. A card names the single thing done
 * the naive way ("flaw"), everything else in the rig stays correct, so each error is seen in isolation.
 */
import { startPage, byTestId } from "./common.ts";
import type { Config } from "./config.ts";
import {
  localToScreen,
  localUnitsPerPx,
  screenMatrix,
  screenToLocal,
  snapOnScreen,
  isEditableOnCanvas,
} from "./coords.lib.ts";
import { cursor, dot, mountGallery, n1, stillDemo, type Card, type Demo } from "./gallery.ts";
import {
  apply,
  distance,
  formatNumber,
  parseTransform,
  precisionFor,
  snapAngle,
  type Matrix,
  type Point,
} from "./geometry.lib.ts";

type Flaw = "place" | "drag" | "hit" | "snap" | "zero" | "round" | "rendered";

type RigOptions = {
  viewBox?: string;
  preserveAspectRatio?: string;
  transform?: string; // of the group
  own?: string; // of the path itself
  points?: [Point, Point];
  inDefs?: boolean;
  flaw?: Flaw | null;
};

type Rig = { path: SVGPathElement; points: () => Point[]; refresh: () => void; destroy: () => void };

function mountLine(stage: HTMLElement, config: Config, options: RigOptions): Rig {
  const { viewBox = "0 0 400 260", transform = "", own = "", inDefs = false, flaw = null } = options;

  const points: Point[] = structuredClone(
    options.points || [
      { x: 10, y: 10 },
      { x: 50, y: 10 },
    ],
  );

  const line = `<g transform="${transform}"><path data-testid="line" transform="${own}" fill="none" stroke="#202124"
    stroke-width="3" vector-effect="non-scaling-stroke"/></g>`;

  stage.innerHTML = `
    <svg viewBox="${viewBox}" preserveAspectRatio="${options.preserveAspectRatio || "xMinYMin meet"}">
      ${inDefs ? `<defs>${line}</defs>` : line}
    </svg>
    <div class="dot" data-testid="dot-0"></div>
    <div class="dot" data-testid="dot-1"></div>
    <div class="measure" data-testid="measure"></div>`;

  const path = stage.querySelector("path") as SVGPathElement;

  const dots = [...stage.querySelectorAll<HTMLElement>(".dot")];

  const measure = stage.querySelector(".measure") as HTMLElement;

  // both ignore the guards of the lib
  const rawMatrix = (): Matrix => path.getScreenCTM() as Matrix;

  const guarded = flaw !== "zero" && flaw !== "rendered";

  const toScreen = (p: Point): Point | null => {
    if (flaw === "place") {
      const box = stage.getBoundingClientRect();

      return { x: box.x + p.x, y: box.y + p.y };
    }

    return guarded ? localToScreen(path, p) : apply(rawMatrix(), p);
  };

  const toLocal = (p: Point): Point | null => {
    if (guarded) {
      return screenToLocal(path, p);
    }

    const { a, b, c, d, e, f } = rawMatrix();

    const det = a * d - b * c;

    return {
      x: (d * (p.x - e) - c * (p.y - f)) / det,
      y: (-b * (p.x - e) + a * (p.y - f)) / det,
    };
  };

  function write(): void {
    const decimals = precisionFor(localUnitsPerPx(path), config.precision);

    const text = (n: number): string => (flaw === "round" || !guarded ? String(n) : formatNumber(n, decimals));

    path.setAttribute("d", `M${text(points[0].x)} ${text(points[0].y)} L${text(points[1].x)} ${text(points[1].y)}`);
  }

  function refresh(): void {
    const box = stage.getBoundingClientRect();

    dots.forEach((dot, i) => {
      const p = toScreen(points[i]);

      dot.hidden = p === null;

      if (p !== null) {
        dot.style.left = `${p.x - box.x - stage.clientLeft}px`;

        dot.style.top = `${p.y - box.y - stage.clientTop}px`;
      }
    });
  }

  function status(text: string): void {
    measure.textContent = `${text}   d="${path.getAttribute("d")}"`;
  }

  let drag: { index: number; start: Point; mouse: Point } | null = null;

  function down(event: PointerEvent): void {
    const mouse = { x: event.clientX, y: event.clientY };

    const box = stage.getBoundingClientRect();

    const index = points.findIndex((p) => {
      // naive: a number from the file compared with pixels
      const where = flaw === "hit" ? p : toScreen(p);

      const from = flaw === "hit" ? { x: mouse.x - box.x, y: mouse.y - box.y } : mouse;

      return where !== null && distance(where, from) <= config.overlay.hitTolerancePx;
    });

    dots.forEach((dot, i) => dot.classList.toggle("selected", i === index));

    if (index === -1) {
      status("click missed");

      return;
    }

    stage.setPointerCapture(event.pointerId);

    drag = { index, start: points[index], mouse };

    status("selected");
  }

  function move(event: PointerEvent): void {
    if (drag === null) {
      return;
    }

    const mouse = { x: event.clientX, y: event.clientY };

    const other = points[1 - drag.index];

    let next: Point | null;

    if (flaw === "drag") {
      // naive: pixels of the mouse added to numbers from the file
      next = { x: drag.start.x + mouse.x - drag.mouse.x, y: drag.start.y + mouse.y - drag.mouse.y };
    } else if (event.shiftKey) {
      const local = toLocal(mouse) as Point;

      next =
        flaw === "snap"
          ? snapAngle(other, local, config.snap.angleDeg)
          : snapOnScreen(path, other, mouse, config.snap.angleDeg);
    } else {
      next = toLocal(mouse);
    }

    if (next === null) {
      return;
    }

    points[drag.index] = next;

    write();

    refresh();

    const matrix = screenMatrix(path);

    const error = matrix ? distance(apply(matrix, points[drag.index]), mouse) : NaN;

    status(`mouse to point: ${error.toFixed(1)}px`);
  }

  function up(): void {
    drag = null;
  }

  stage.addEventListener("pointerdown", down);

  stage.addEventListener("pointermove", move);

  stage.addEventListener("pointerup", up);

  const observer = new ResizeObserver(refresh);

  observer.observe(stage);

  write();

  refresh();

  if (guarded && !isEditableOnCanvas(path)) {
    status("not editable on canvas");
  } else {
    status("drag a dot");
  }

  return {
    path,
    points: () => points,
    refresh,
    destroy: () => {
      observer.disconnect();

      stage.removeEventListener("pointerdown", down);

      stage.removeEventListener("pointermove", move);

      stage.removeEventListener("pointerup", up);
    },
  };
}

/**
 * The mouse drags the right end of the line by "by" pixels.
 * write: what an editor puts into the file for given matrix and movement.
 */
function dragDemo(
  transform: string,
  by: Point,
  write: (start: Point, delta: Point, matrix: Matrix) => Point,
  text: string,
): Demo {
  const matrix = parseTransform(transform);

  const start = { x: 50, y: 10 };

  return {
    seconds: 4,
    viewBox: "0 0 400 200",
    frame: (t) => {
      const delta = { x: by.x * t, y: by.y * t };

      const from = apply(matrix, start);

      const mouse = { x: from.x + delta.x, y: from.y + delta.y };

      const local = write(start, delta, matrix);

      const end = Number.isFinite(local.x) ? apply(matrix, local) : from;

      const begin = apply(matrix, { x: 10, y: 10 });

      return {
        svg: `<path d="M${begin.x} ${begin.y}L${end.x} ${end.y}" stroke="#202124" stroke-width="3"/>
          <path d="M${mouse.x} ${mouse.y}L${end.x} ${end.y}" stroke="#d93025" stroke-dasharray="4 3"/>
          ${dot(end)}${cursor(mouse)}`,
        code: `&lt;g transform="${transform}"&gt; &lt;path d="M10 10 L<mark>${n1(local.x)} ${n1(local.y)}</mark>" /&gt;`,
        text: `${text} Distance between mouse and point: ${Math.round(distance(end, mouse))}px.`,
      };
    },
  };
}

const naiveDrag = (start: Point, delta: Point): Point => ({ x: start.x + delta.x, y: start.y + delta.y });

function createCards(config: Config): Card[] {
  const card = (id: string, flaw: Flaw, text: string, options: RigOptions, demo: Demo): Card => ({
    id,
    text,
    demo,
    mount: (stage, mode) => mountLine(stage, config, { ...options, flaw: mode === "naive" ? flaw : null }).destroy,
  });

  const doubled = { transform: "translate(100 50) scale(2)" };

  const line = `<path d="M120 70H200" stroke="#202124" stroke-width="3"/>`;

  return [
    card(
      "E1",
      "place",
      "The dot is drawn at the number from the file, 10,10. The line starts at 120,70.",
      doubled,
      stillDemo(
        (t) => line + dot({ x: 10 + 110 * t, y: 10 + 60 * t }) + dot({ x: 50 + 150 * t, y: 10 + 60 * t }),
        (t) => (t < 1 ? "dot at <mark>10, 10</mark>" : "dot at 10,10 × 2 + 100,50 = <mark>120, 70</mark>"),
        "Dots start where a naive editor draws them and travel to where they belong.",
      ),
    ),
    card(
      "E2",
      "drag",
      "The mouse moves by 30px, the editor writes +30 and the group doubles it. The point runs away.",
      doubled,
      dragDemo(doubled.transform, { x: 60, y: 30 }, naiveDrag, "Pixels are added directly to numbers in d."),
    ),
    card(
      "E3",
      "drag",
      "The group is rotated by 90 degrees, so moving the mouse right moves the point down.",
      { transform: "translate(200 40) rotate(90) scale(2)" },
      dragDemo(
        "translate(200 40) rotate(90)",
        { x: 90, y: 0 },
        naiveDrag,
        "Mouse goes right, x in d grows, but x points down.",
      ),
    ),
    card(
      "E4",
      "hit",
      "Click a dot: the click in pixels is compared with units from the file, they never meet.",
      doubled,
      stillDemo(
        (t) => line + dot({ x: 120, y: 70 }) + cursor({ x: 260 - 140 * t, y: 150 - 80 * t }),
        (t) => (t < 1 ? "click…" : "mouse 120, 70 compared to <mark>10, 10</mark> → missed"),
        "The mouse is exactly over the dot and the editor says there is nothing there.",
      ),
    ),
    card(
      "E5",
      "snap",
      "Drag with ⇧ in a group which is stretched. 45° counted in the file is a different angle on the screen.",
      { transform: "translate(40 60) scale(4 1)" },
      stillDemo(
        (t) => {
          const y = 60 + 80 * t;

          return `<path d="M60 60L140 ${y}" stroke="#188038" stroke-width="2"/>
            <path d="M60 60L${60 + 320 * t} ${y}" stroke="#d93025" stroke-width="2"/>`;
        },
        () => `scale(4 1): 45° in the file = <mark>14°</mark> on the screen`,
        "Green: 45° which the user expects. Red: 45° of the stretched group.",
      ),
    ),
    card(
      "E6",
      "zero",
      "Group with scale(0). There is no way back from the screen to the file, dividing by zero gives NaN.",
      { transform: "translate(200 120) scale(0)" },
      dragDemo(
        "translate(200 100) scale(0)",
        { x: 60, y: 0 },
        () => ({ x: NaN, y: NaN }),
        "One such drag and the path is broken for good.",
      ),
    ),
    card(
      "E7",
      "round",
      "The result of the division is written as it is. Drag a dot and read d.",
      { transform: "translate(60 40) rotate(17) scale(1.7)" },
      stillDemo(
        () => line + dot({ x: 200, y: 70 }),
        (t) => (t < 0.6 ? `L<mark>24.999999999999996 10.000000000000002</mark>` : `L<mark>25 10</mark>`),
        "The picture is the same, the file and the url are full of digits which mean nothing.",
      ),
    ),
    card(
      "E8",
      "rendered",
      "The path is inside of <defs>, it is nowhere on the screen. The naive editor still offers its points.",
      { inDefs: true, points: [{ x: 120, y: 90 }, { x: 260, y: 90 }] }, // prettier-ignore
      stillDemo(
        () => dot({ x: 120, y: 90 }) + dot({ x: 260, y: 90 }),
        () => `&lt;defs&gt;&lt;path d="M120 90 L260 90" /&gt;&lt;/defs&gt;`,
        "Handles of a shape which nobody sees.",
      ),
    ),
  ];
}

function mountPlayground(config: Config): void {
  const values = { translateX: 100, translateY: 40, scale: 2, rotate: 15, skewX: 0, zoom: 1 };

  const ranges: Record<keyof typeof values, [number, number, number]> = {
    translateX: [0, 300, 1],
    translateY: [0, 200, 1],
    scale: [0, 5, 0.1],
    rotate: [-180, 180, 1],
    skewX: [-60, 60, 1],
    zoom: [0.25, 4, 0.05],
  };

  const stage = byTestId("playground");

  const controls = byTestId("controls");

  const readout = byTestId("readout");

  const rig = mountLine(stage, config, {});

  const svg = stage.querySelector("svg") as SVGSVGElement;

  const group = stage.querySelector("g") as SVGGElement;

  function show(mouse: Point | null): void {
    const local = mouse && screenToLocal(rig.path, mouse);

    const matrix = screenMatrix(rig.path);

    const list =
      matrix && Object.values({ a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d, e: matrix.e, f: matrix.f });

    readout.textContent = [
      `<g transform="${group.getAttribute("transform")}"><path d="${rig.path.getAttribute("d")}" /></g>`,
      `mouse on the screen: ${mouse ? `${n1(mouse.x)}, ${n1(mouse.y)}` : "-"}`,
      `the same place in the path: ${local ? `${n1(local.x)}, ${n1(local.y)}` : "-"}`,
      `matrix: ${list ? list.map((n) => formatNumber(n, 3)).join("  ") : "no way back, not editable"}`,
    ].join("\n");
  }

  function update(): void {
    group.setAttribute(
      "transform",
      `translate(${values.translateX} ${values.translateY}) rotate(${values.rotate}) skewX(${values.skewX}) scale(${values.scale})`,
    );

    svg.setAttribute("viewBox", `0 0 ${400 / values.zoom} ${260 / values.zoom}`);

    rig.refresh();

    show(null);
  }

  for (const key of Object.keys(values) as (keyof typeof values)[]) {
    const [min, max, step] = ranges[key];

    const label = document.createElement("label");

    label.innerHTML = `<span></span><input type="range" min="${min}" max="${max}" step="${step}"
      value="${values[key]}" data-testid="control-${key}" />`;

    const input = label.querySelector("input") as HTMLInputElement;

    const caption = label.querySelector("span") as HTMLElement;

    caption.textContent = `${key}: ${values[key]}`;

    input.addEventListener("input", () => {
      values[key] = Number(input.value);

      caption.textContent = `${key}: ${values[key]}`;

      update();
    });

    controls.append(label);
  }

  stage.addEventListener("pointermove", (event) => show({ x: event.clientX, y: event.clientY }));

  update();
}

startPage("coords", (config) => {
  mountPlayground(config);

  mountGallery(byTestId("gallery"), "coords", createCards(config));

  // tests mount the same rig with many other combinations of transforms
  Object.assign(window, { mountLine: (stage: HTMLElement, options: RigOptions) => mountLine(stage, config, options) });
});
