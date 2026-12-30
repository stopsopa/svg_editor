/**
 * Page script of overlay.html - case study of overlay.lib.ts (PLAN.md section 4.6).
 *
 * Built from one building block, a "scene": an artwork svg with a two point line inside a transformed group,
 * anchor marks for its ends, zoom buttons and live readouts. A scene runs in two modes:
 *   fixed - artwork hosted in a shadow root, marks drawn by overlay.lib.ts in a separate layer in screen pixels
 *   naive - chosen aspect is done the "obvious" wrong way, to show and MEASURE the error:
 *             inside   - marks are appended into the user's svg, next to the line (errors O1 - O6)
 *             mouse    - drag handled with mouse events on the canvas, without pointer capture (O7)
 *             exact    - no hit zone around a mark, it has to be hit exactly (O8)
 *             noredraw - overlay is not redrawn when the artwork is zoomed (O9)
 * Naive implementations live only here, never in overlay.lib.ts.
 *
 * Positions are measured against the same oracle as on coords.html: tiny marker elements at the line ends.
 */
import { Idiomorph } from "idiomorph";

import { boot, el } from "./common.ts";
import type { Config } from "./config.ts";
import { formatLocal, localToScreen, screenMatrix, screenToLocal } from "./coords.lib.ts";
import { distance } from "./geometry.lib.ts";
import type { Point } from "./geometry.lib.ts";
import { capturePointer, createArtworkRoot, drawAnchor, mountOverlay } from "./overlay.lib.ts";
import type { Overlay } from "./overlay.lib.ts";

const SVG = "http://www.w3.org/2000/svg";

type Aspect = "inside" | "mouse" | "exact" | "noredraw";

type Mode = "fixed" | "naive";

type SceneOptions = {
  id: string;
  group: string;
  naive: Aspect;
  // extra content of the artwork: a later shape covering the second end of the line, or a style sheet
  extra?: "cover" | "style";
};

const WIDTH = 360;

const HEIGHT = 200;

const INITIAL: [Point, Point] = [
  { x: 20, y: 20 },
  { x: 70, y: 40 },
];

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

function createScene(options: SceneOptions, config: Config, host: HTMLElement): void {
  const { id } = options;

  let mode: Mode = "fixed";

  let zoom = 1;

  let text: [string, string][] = [];

  let selected = -1;

  // things rebuilt on every build()
  let artwork: SVGSVGElement;

  let path: SVGPathElement;

  let group: SVGGElement;

  let markers: SVGElement[] = [];

  let overlay: Overlay | null = null;

  let cleanups: (() => void)[] = [];

  let lastCursor: Point | null = null;

  const canvas = el("div", { class: "scene-canvas", "data-testid": `${id}-canvas` });

  canvas.style.width = `${WIDTH}px`;

  canvas.style.height = `${HEIGHT}px`;

  const readouts: Record<string, HTMLElement> = {};

  function readout(name: string, label: string): HTMLElement {
    const value = el("span", { "data-testid": `${id}-${name}` }, ["-"]);

    readouts[name] = value;

    return el("div", { class: "scene-readout" }, [`${label}: `, value]);
  }

  const modeButton = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `${id}-mode` });

  const resetButton = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `${id}-reset` }, ["reset"]);

  const editButton = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `${id}-textedit` }, ["simulate text edit"]);

  const zoomButtons = [0.25, 1, 2, 8].map((value) => {
    const button = el("button", { type: "button", class: "secondary", "data-testid": `${id}-zoom-${value}` }, [`${value}×`]);

    button.addEventListener("click", () => setZoom(value));

    return button;
  });

  const victim = el("span", { class: "scene-victim", "data-testid": `${id}-victim` }, ["text of the editor"]);

  const root = el("div", { class: "scene", "data-testid": id, "data-mode": mode }, [
    canvas,
    el("div", { class: "scene-info" }, [
      el("div", { class: "gcp-css scene-buttons" }, [modeButton, resetButton, editButton]),
      el("div", { class: "gcp-css gcp-small scene-buttons" }, ["zoom ", el("div", { class: "button-group" }, zoomButtons)]),
      readout("leaked", "editor nodes found in the saved svg"),
      readout("anchors", "anchor marks on screen"),
      readout("size", "size of a mark (px)"),
      readout("ontop", "mark is on top at its own position"),
      readout("fill", "fill of a mark"),
      readout("error", "mark away from the line end (px)"),
      readout("selected", "selected anchor"),
      readout("serialised", "saved svg"),
      el("div", { class: "scene-readout" }, ["sample ", victim]),
    ]),
  ]);

  function isNaive(aspect: Aspect): boolean {
    return mode === "naive" && options.naive === aspect;
  }

  function points(): Point[] {
    return text.map(([x, y]) => ({ x: Number(x), y: Number(y) }));
  }

  /**
   * The artwork as it would be written to the file: source of the "text" pane and of the morph.
   */
  function sourceSvg(): SVGSVGElement {
    const svg = svgEl("svg", {
      xmlns: SVG,
      width: String(WIDTH),
      height: String(HEIGHT),
      viewBox: `0 0 ${WIDTH / zoom} ${HEIGHT / zoom}`,
    }) as SVGSVGElement;

    if (options.extra === "style") {
      const style = svgEl("style");

      // a style sheet a pasted file may easily contain
      style.textContent = `circle, path { fill: rgb(255, 0, 0); } [data-testid="${id}-victim"] { color: rgb(255, 0, 0); }`;

      svg.append(style);
    }

    const g = svgEl("g", { transform: options.group });

    const current = points();

    g.append(
      svgEl("path", {
        d: `M${text[0][0]} ${text[0][1]} L${text[1][0]} ${text[1][1]}`,
        fill: "none",
        stroke: "#202124",
        "stroke-width": "2",
        "data-testid": `${id}-path`,
      }),
      ...current.map((point, index) =>
        svgEl("circle", { cx: String(point.x), cy: String(point.y), r: "0.0001", fill: "none", stroke: "none", "data-testid": `${id}-marker-${index}` }),
      ),
    );

    svg.append(g);

    if (options.extra === "cover") {
      // a later shape lying over the second end of the line
      svg.append(svgEl("rect", { x: "180", y: "100", width: "60", height: "40", fill: "#fbbc04", opacity: "0.6", "data-testid": `${id}-cover` }));
    }

    return svg;
  }

  function serialise(): string {
    return new XMLSerializer().serializeToString(artwork);
  }

  function markElements(): Element[] {
    if (isNaive("inside")) {
      return [...artwork.querySelectorAll("[data-editor]")];
    }

    if (overlay === null) {
      return [];
    }

    return [...overlay.root.querySelectorAll('[data-mark="anchor"] path')];
  }

  function measure(): void {
    const marks = markElements();

    const saved = serialise();

    readouts.leaked.textContent = String((saved.match(/data-editor/g) || []).length);

    readouts.serialised.textContent = saved.length > 160 ? `${saved.slice(0, 160)}…` : saved;

    readouts.anchors.textContent = String(marks.length);

    readouts.selected.textContent = selected === -1 ? "none" : String(selected);

    const last = marks[1];

    if (last === undefined) {
      for (const name of ["size", "ontop", "fill", "error"]) {
        readouts[name].textContent = "-";
      }

      return;
    }

    const rect = last.getBoundingClientRect();

    readouts.size.textContent = `${rect.width.toFixed(1)} × ${rect.height.toFixed(1)}`;

    const center = centerOf(last);

    // what the mouse would hit at the centre of the mark
    let top: Element | null = document.elementFromPoint(center.x, center.y);

    while (top !== null && top.shadowRoot !== null) {
      top = top.shadowRoot.elementFromPoint(center.x, center.y);
    }

    const hitZone = last.parentElement === null ? null : last.parentElement.querySelector("circle");

    readouts.ontop.textContent = top !== null && (top === last || top === hitZone) ? "yes" : "no";

    readouts.fill.textContent = getComputedStyle(last).fill;

    readouts.error.textContent = Math.max(...marks.map((mark, index) => distance(centerOf(mark), centerOf(markers[index])))).toFixed(2);
  }

  function drawInside(): void {
    for (const stale of artwork.querySelectorAll("[data-editor]")) {
      stale.remove();
    }

    for (const [index, point] of points().entries()) {
      // the mark is a shape of the user's document: same group, local units
      group.append(
        svgEl("circle", {
          "data-editor": "",
          cx: String(point.x),
          cy: String(point.y),
          r: String(config.overlay.anchorSizePx / 2),
          fill: index === selected ? config.overlay.colors.anchor : "#ffffff",
          stroke: config.overlay.colors.anchor,
          "stroke-width": "1.5",
          "data-testid": `${id}-anchor-${index}`,
        }),
      );
    }
  }

  function redraw(now: boolean): void {
    if (isNaive("inside")) {
      drawInside();

      measure();

      return;
    }

    if (overlay !== null) {
      if (now) {
        overlay.redrawNow();
      } else {
        overlay.redraw();
      }
    }
  }

  function applyPoints(): void {
    path.setAttribute("d", `M${text[0][0]} ${text[0][1]} L${text[1][0]} ${text[1][1]}`);

    for (const [index, point] of points().entries()) {
      markers[index].setAttribute("cx", String(point.x));

      markers[index].setAttribute("cy", String(point.y));
    }
  }

  function moveTo(index: number, client: Point): void {
    const local = screenToLocal(path, client);

    const matrix = screenMatrix(path);

    if (local === null || matrix === null) {
      return;
    }

    text[index] = [formatLocal(matrix, local.x, config.precision), formatLocal(matrix, local.y, config.precision)];

    applyPoints();

    redraw(true);
  }

  function indexOfHit(target: EventTarget | null): number {
    if (!(target instanceof Element)) {
      return -1;
    }

    const testId = target.getAttribute("data-testid") || "";

    const match = testId.match(new RegExp(`^${id}-anchor-(\\d)(-hit)?$`));

    return match === null ? -1 : Number(match[1]);
  }

  function build(): void {
    for (const cleanup of cleanups) {
      cleanup();
    }

    cleanups = [];

    if (overlay !== null) {
      overlay.destroy();

      overlay = null;
    }

    canvas.replaceChildren();

    artwork = sourceSvg();

    const artworkHost = el("div", { class: "scene-artwork" });

    canvas.append(artworkHost);

    if (isNaive("inside")) {
      // the user's svg sits in the page itself
      artworkHost.append(artwork);
    } else {
      createArtworkRoot(artworkHost).append(artwork);
    }

    path = artwork.querySelector("path") as SVGPathElement;

    group = path.parentElement as unknown as SVGGElement;

    markers = [...artwork.querySelectorAll('circle[data-testid*="-marker-"]')] as SVGElement[];

    let dragging = -1;

    let offset = { x: 0, y: 0 };

    function start(index: number, client: Point): void {
      const position = localToScreen(path, points()[index]);

      offset = position === null ? { x: 0, y: 0 } : { x: client.x - position.x, y: client.y - position.y };

      dragging = index;

      selected = index;

      redraw(true);
    }

    function move(client: Point): void {
      if (dragging !== -1) {
        lastCursor = { x: client.x - offset.x, y: client.y - offset.y };

        moveTo(dragging, lastCursor);
      }
    }

    if (isNaive("inside") || isNaive("mouse")) {
      // mouse events on the canvas only: nothing is heard once the mouse leaves it
      const down = (event: MouseEvent): void => {
        const index = indexOfHit(event.target);

        if (index === -1) {
          selected = -1;

          redraw(true);
        } else {
          start(index, { x: event.clientX, y: event.clientY });
        }
      };

      const mouseMove = (event: MouseEvent): void => move({ x: event.clientX, y: event.clientY });

      const up = (): void => {
        dragging = -1;
      };

      canvas.addEventListener("mousedown", down);

      canvas.addEventListener("mousemove", mouseMove);

      canvas.addEventListener("mouseup", up);

      cleanups.push(() => {
        canvas.removeEventListener("mousedown", down);

        canvas.removeEventListener("mousemove", mouseMove);

        canvas.removeEventListener("mouseup", up);
      });
    }

    if (!isNaive("inside")) {
      overlay = mountOverlay(canvas, config.overlay);

      overlay.root.setAttribute("data-testid", `${id}-overlay`);

      overlay.layer("bezier", (g, context) => {
        for (const [index, point] of points().entries()) {
          const screen = localToScreen(path, point);

          if (screen !== null) {
            const mark = drawAnchor(g, context, screen, { selected: index === selected, testId: `${id}-anchor-${index}` });

            if (isNaive("exact")) {
              // no tolerance zone: only the drawn mark itself can be hit
              (mark.querySelector("circle") as SVGElement).setAttribute("r", String(config.overlay.anchorSizePx / 2));
            }
          }
        }

        measure();
      });

      if (!isNaive("mouse")) {
        cleanups.push(
          capturePointer(overlay.root, (event) => indexOfHit(event.target) !== -1, {
            start: (event) => start(indexOfHit(event.target), { x: event.clientX, y: event.clientY }),
            move: (event) => move({ x: event.clientX, y: event.clientY }),
            end: () => {
              dragging = -1;
            },
          }),
        );

        const deselect = (event: PointerEvent): void => {
          if (indexOfHit(event.target) === -1) {
            selected = -1;

            redraw(true);
          }
        };

        canvas.addEventListener("pointerdown", deselect);

        cleanups.push(() => canvas.removeEventListener("pointerdown", deselect));
      }

      overlay.redrawNow();
    }

    root.setAttribute("data-mode", mode);

    modeButton.textContent = mode === "fixed" ? "mode: fixed (click for naive)" : "mode: NAIVE (click for fixed)";

    redraw(true);
  }

  function setZoom(value: number): void {
    zoom = value;

    artwork.setAttribute("viewBox", `0 0 ${WIDTH / zoom} ${HEIGHT / zoom}`);

    root.setAttribute("data-zoom", String(zoom));

    if (isNaive("noredraw")) {
      // artwork moved, nobody told the overlay
      measure();

      return;
    }

    redraw(false);
  }

  function reset(): void {
    text = INITIAL.map((point) => [String(point.x), String(point.y)]) as [string, string][];

    selected = -1;

    zoom = 1;

    lastCursor = null;

    root.setAttribute("data-zoom", "1");

    build();
  }

  modeButton.addEventListener("click", () => {
    mode = mode === "fixed" ? "naive" : "fixed";

    reset();
  });

  resetButton.addEventListener("click", () => reset());

  // what happens when the user edits the source text: the live tree is morphed to match the text.
  // The text never contains editor marks, because they are not part of the document
  editButton.addEventListener("click", () => {
    Idiomorph.morph(artwork, sourceSvg(), { morphStyle: "outerHTML" });

    path = artwork.querySelector("path") as SVGPathElement;

    group = path.parentElement as unknown as SVGGElement;

    markers = [...artwork.querySelectorAll('circle[data-testid*="-marker-"]')] as SVGElement[];

    if (isNaive("inside")) {
      measure();
    } else {
      redraw(true);
    }
  });

  host.append(root);

  reset();

  // "mark is on top" asks the browser what lies at a point of the viewport: it has an answer only
  // for points which are visible, so the readouts are refreshed when the page is scrolled
  window.addEventListener("scroll", () => measure(), { passive: true });
}

type Card = { id: string; title: string; text: string; tryIt: string; scene: Omit<SceneOptions, "id"> };

const planGroup = "translate(60,40) scale(2)";

const cards: Card[] = [
  {
    id: "O1",
    title: "editor graphics leak into the file",
    text: "The live svg is what gets saved. Marks appended into it are saved too: they show up in the source text, in the link and in the downloaded file.",
    tryIt: "Switch to naive and look at the saved svg: it contains the circles of the editor.",
    scene: { group: planGroup, naive: "inside" },
  },
  {
    id: "O2",
    title: "a text edit wipes the handles",
    text: "When the source text is edited, the live tree is morphed to match the text. Marks are not in the text, so the morph removes them.",
    tryIt: 'In naive mode press "simulate text edit": the marks are gone.',
    scene: { group: planGroup, naive: "inside" },
  },
  {
    id: "O3",
    title: "handles change size with zoom",
    text: "Inside the artwork one unit follows the zoom. At 8× the marks are blobs covering the shape, at 0.25× they are too small to see or grab.",
    tryIt: "Use the zoom buttons in both modes and watch the size readout.",
    scene: { group: planGroup, naive: "inside" },
  },
  {
    id: "O4",
    title: "handles get deformed",
    text: "This group is stretched three times horizontally. A round mark placed inside it becomes an ellipse.",
    tryIt: "In naive mode the size readout shows a width three times the height.",
    scene: { group: "translate(40,60) scale(3,1)", naive: "inside" },
  },
  {
    id: "O5",
    title: "handles hidden",
    text: "A yellow shape comes later in the file than the line, so it is drawn over the second end of the line. A mark drawn inside the document, next to the line, ends up under that shape too: half hidden and impossible to click.",
    tryIt: "In naive mode try to grab the end under the yellow shape: the click lands on the shape. In fixed mode the mark is on top and can be dragged.",
    scene: { group: planGroup, naive: "inside", extra: "cover" },
  },
  {
    id: "O6",
    title: "styles of the user's svg repaint the editor",
    text: "The pasted svg has a style sheet. A style sheet of an svg placed in the page applies to the whole page: marks turn red, and so does a text of the editor outside of the drawing.",
    tryIt: "In naive mode the marks and the sample text below turn red.",
    scene: { group: planGroup, naive: "inside", extra: "style" },
  },
  {
    id: "O7",
    title: "drag stops at the edge",
    text: "With mouse events on the canvas, nothing is heard once the mouse leaves it. Release the button outside and the editor never learns the drag ended: back inside, the point follows the mouse with no button pressed.",
    tryIt: "In naive mode drag an end out of the box, release, move back in.",
    scene: { group: planGroup, naive: "mouse" },
  },
  {
    id: "O8",
    title: "hit area too small",
    text: "A mark of 8 pixels has to be hit exactly. With an invisible zone around it a click a few pixels off still grabs it.",
    tryIt: "Click 5 pixels beside a mark in both modes.",
    scene: { group: planGroup, naive: "exact" },
  },
  {
    id: "O9",
    title: "drift",
    text: "The risk of the overlay itself: it does not move on its own. If the artwork is zoomed and the overlay is not redrawn, the marks stay where the line used to be.",
    tryIt: "In naive mode press a zoom button: the line moves, the marks do not.",
    scene: { group: planGroup, naive: "noredraw" },
  },
];

boot("overlay", (config: Config) => {
  const gallery = document.querySelector('[data-testid="gallery"]') as HTMLElement;

  for (const card of cards) {
    const slot = el("div");

    gallery.append(
      el("article", { class: "gallery-card", id: card.id, "data-testid": `card-${card.id}` }, [
        el("h3", {}, [`${card.id} · ${card.title}`]),
        el("p", {}, [card.text]),
        el("p", { class: "gallery-try" }, [card.tryIt]),
        slot,
      ]),
    );

    createScene({ ...card.scene, id: card.id }, config, slot);
  }
});
