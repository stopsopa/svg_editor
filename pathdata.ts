/**
 * Page script of pathdata.html - case study of pathdata.lib.ts (PLAN.md section 4.2).
 *
 * What the page shows:
 *   1. playground  - a path drawn on top, its "d" printed below split into segments. Hovering a segment in the
 *                    text highlights its marks on the drawing and the other way round. Dragging an anchor or
 *                    a control point flashes exactly the segments which were rewritten.
 *   2. comparison  - the same path as the naive "rewrite everything to M L C Z" would write it,
 *                    with the number of rewritten segments in both approaches
 *   3. rule log    - which rule of the lib fired for every rewritten segment of the last edit
 *   4. demos       - one button per edit rule: loads a path and replays a drag, picture and text change together
 *
 * Marks are drawn with overlay.lib.ts, positions converted with coords.lib.ts - the page is also
 * the first real consumer of those two libs.
 */
import { boot, el } from "./common.ts";
import type { Config } from "./config.ts";
import { localToScreen, precisionOf, screenMatrix, screenToLocal } from "./coords.lib.ts";
import { roundTo } from "./geometry.lib.ts";
import type { Point } from "./geometry.lib.ts";
import { capturePointer, drawAnchor, drawLine, mountOverlay } from "./overlay.lib.ts";
import { encode, normalizeAll, parsePath, serializePath, toAbsolute, toDesired } from "./pathdata.lib.ts";
import type { Change, Desired, PathData } from "./pathdata.lib.ts";

const SVG = "http://www.w3.org/2000/svg";

type Role = "to" | "c1" | "c2" | "c";

type Demo = { id: string; label: string; d: string; segment: number; role: Role; to: Point; note: string };

const TAB = "M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z";

const demos: Demo[] = [
  {
    id: "locality",
    label: "locality + chain compensation",
    d: TAB,
    segment: 1,
    role: "to",
    to: { x: 95, y: 10 },
    note: "The corner moves 5 units right. Only h80 and the segment after it change; the arc and the rest keep every character.",
  },
  {
    id: "keeptype",
    label: "keep type",
    d: TAB,
    segment: 2,
    role: "to",
    to: { x: 90, y: 45 },
    note: "The corner moves straight down: v stays v. The relative arc after it starts lower and is compensated to end where it did.",
  },
  {
    id: "upgrade",
    label: "fallback upgrade",
    d: "M10 10 H50 V40 H10 Z",
    segment: 1,
    role: "to",
    to: { x: 50, y: 15 },
    note: "H can only go horizontally. Its end is moved down, so this one segment becomes L. Nothing else changes.",
  },
  {
    id: "expand",
    label: "S expansion",
    d: "M10 40 C10 20 30 20 40 40 S70 60 70 40",
    segment: 1,
    role: "c2",
    to: { x: 34, y: 26 },
    note: "S borrows its first handle from the curve before it. That handle is moved, so S is written out as a full C and keeps its shape.",
  },
  {
    id: "arc",
    label: "arc end point",
    d: TAB,
    segment: 3,
    role: "to",
    to: { x: 76, y: 54 },
    note: "The end of the arc is dragged. It stays a true arc with radius 10, only its end numbers change.",
  },
  {
    id: "start",
    label: "first anchor and Z",
    d: "M10 10 l40 0 l0 30 z",
    segment: 0,
    role: "to",
    to: { x: 14, y: 16 },
    note: "The starting point moves. Z needs no change, it always returns to the start. The first relative line is compensated.",
  },
];

boot("pathdata", (config: Config) => {
  const canvas = document.querySelector('[data-testid="pd-canvas"]') as HTMLElement;

  const input = document.querySelector('[data-testid="pd-input"]') as HTMLInputElement;

  const wrapper = input.closest(".input-wrapper") as HTMLElement;

  const errorBox = document.querySelector('[data-testid="pd-error"]') as HTMLElement;

  const textBox = document.querySelector('[data-testid="pd-d"]') as HTMLElement;

  const logBox = document.querySelector('[data-testid="pd-log"]') as HTMLElement;

  const keepBox = document.querySelector('[data-testid="pd-keep"]') as HTMLElement;

  const naiveBox = document.querySelector('[data-testid="pd-naive"]') as HTMLElement;

  const keepCount = document.querySelector('[data-testid="pd-keep-count"]') as HTMLElement;

  const naiveCount = document.querySelector('[data-testid="pd-naive-count"]') as HTMLElement;

  const demoBox = document.querySelector('[data-testid="pd-demos"]') as HTMLElement;

  const noteBox = document.querySelector('[data-testid="pd-note"]') as HTMLElement;

  const artwork = document.createElementNS(SVG, "svg") as SVGSVGElement;

  artwork.setAttribute("width", "480");

  artwork.setAttribute("height", "280");

  artwork.setAttribute("viewBox", "0 0 120 70");

  artwork.setAttribute("data-testid", "pd-artwork");

  const shape = document.createElementNS(SVG, "path") as SVGPathElement;

  shape.setAttribute("fill", "#e8f0fe");

  shape.setAttribute("stroke", "#202124");

  shape.setAttribute("stroke-width", "0.6");

  shape.setAttribute("data-testid", "pd-path");

  artwork.append(shape);

  canvas.append(artwork);

  const overlay = mountOverlay(canvas, config.overlay);

  // the path as it was loaded: what "rewritten" is counted against
  let source = parsePath(TAB);

  let path: PathData = source;

  let changes: Change[] = [];

  let hovered = -1;

  function decimals(): number {
    const matrix = screenMatrix(shape);

    return matrix === null ? config.precision.max : precisionOf(matrix, config.precision);
  }

  /**
   * Moves one point of one segment and lets the lib decide what has to be rewritten.
   * base: the path the gesture started from. Every step of a drag is encoded from it, not from the previous
   * step, so the result and the rule log describe the whole gesture (h80 → h85), not its last pixel.
   */
  function movePoint(base: PathData, segment: number, role: Role, local: Point): void {
    const digits = decimals();

    const desired: Desired[] = toDesired(base);

    const target = desired[segment] as unknown as Record<string, Point>;

    if (!(role in target)) {
      return;
    }

    target[role] = { x: roundTo(local.x, digits), y: roundTo(local.y, digits) };

    const result = encode(base, desired, { decimals: digits });

    path = result.path;

    changes = result.changes;

    render();
  }

  function renderText(): void {
    const changed = new Set(changes.filter((change) => change.rule !== "removed").map((change) => change.index));

    textBox.replaceChildren(
      ...path.segments.map((segment, index) => {
        const classes = ["pd-segment"];

        if (changed.has(index)) {
          classes.push("pd-changed");
        }

        if (index === hovered) {
          classes.push("pd-hovered");
        }

        const span = el("span", { class: classes.join(" "), "data-testid": `pd-seg-${index}`, "data-index": String(index) }, [segment.lead + segment.text]);

        return span;
      }),
      path.trailing,
    );

    logBox.replaceChildren(
      ...changes.map((change) =>
        el("li", { "data-testid": `pd-log-${change.index}`, "data-rule": change.rule }, [
          el("code", {}, [change.before.trim() === "" ? "(new)" : change.before.trim()]),
          " → ",
          el("code", {}, [change.after.trim() === "" ? "(removed)" : change.after.trim()]),
          ` : ${change.detail}`,
        ]),
      ),
    );

    if (changes.length === 0) {
      logBox.replaceChildren(el("li", { class: "pd-muted" }, ["nothing rewritten yet - drag a point"]));
    }

    // comparison with the naive way
    const total = path.segments.length;

    const kept = path.segments.filter((segment, index) => {
      const before = source.segments[index];

      return before !== undefined && before.lead + before.text === segment.lead + segment.text;
    }).length;

    keepBox.textContent = serializePath(path);

    keepCount.textContent = `${total - kept} of ${total} segments rewritten`;

    const naive = normalizeAll(path, { decimals: decimals() });

    const naiveKept = naive.segments.filter((segment, index) => {
      const before = source.segments[index];

      return before !== undefined && before.text === segment.text;
    }).length;

    naiveBox.textContent = serializePath(naive);

    naiveCount.textContent = `${total - naiveKept} of ${total} segments rewritten`;
  }

  function render(): void {
    const d = serializePath(path);

    shape.setAttribute("d", d);

    if (document.activeElement !== input) {
      input.value = d;
    }

    renderText();

    overlay.redrawNow();
  }

  overlay.layer("bezier", (group, context) => {
    const absolute = toAbsolute(path);

    for (const [index, abs] of absolute.entries()) {
      if (abs.type === "Z") {
        continue;
      }

      const selected = index === hovered;

      const to = localToScreen(shape, abs.to);

      const from = localToScreen(shape, abs.from);

      if (to === null || from === null) {
        continue;
      }

      if (abs.type === "C") {
        const c1 = localToScreen(shape, abs.c1);

        const c2 = localToScreen(shape, abs.c2);

        if (c1 !== null && c2 !== null) {
          drawLine(group, context, from, c1);

          drawLine(group, context, to, c2);

          drawAnchor(group, context, c1, { kind: "handle", selected, testId: `pd-c1-${index}` });

          drawAnchor(group, context, c2, { kind: "handle", selected, testId: `pd-c2-${index}` });
        }
      }

      if (abs.type === "Q") {
        const c = localToScreen(shape, abs.c);

        if (c !== null) {
          drawLine(group, context, from, c);

          drawLine(group, context, to, c);

          drawAnchor(group, context, c, { kind: "handle", selected, testId: `pd-c-${index}` });
        }
      }

      drawAnchor(group, context, to, { shape: "square", selected, testId: `pd-to-${index}` });
    }
  });

  function parseTarget(target: EventTarget | null): { segment: number; role: Role } | null {
    if (!(target instanceof Element)) {
      return null;
    }

    const match = (target.getAttribute("data-testid") || "").match(/^pd-(to|c1|c2|c)-(\d+)-hit$/);

    return match === null ? null : { segment: Number(match[2]), role: match[1] as Role };
  }

  let dragging: { segment: number; role: Role; offset: Point; base: PathData } | null = null;

  capturePointer(overlay.root, (event) => parseTarget(event.target) !== null, {
    start: (event) => {
      const target = parseTarget(event.target);

      if (target === null) {
        return false;
      }

      const abs = toAbsolute(path)[target.segment] as unknown as Record<string, Point>;

      const screen = localToScreen(shape, abs[target.role]);

      if (screen === null) {
        return false;
      }

      dragging = { ...target, offset: { x: event.clientX - screen.x, y: event.clientY - screen.y }, base: path };

      hovered = target.segment;

      return true;
    },
    move: (event) => {
      if (dragging === null) {
        return;
      }

      const local = screenToLocal(shape, { x: event.clientX - dragging.offset.x, y: event.clientY - dragging.offset.y });

      if (local !== null) {
        movePoint(dragging.base, dragging.segment, dragging.role, local);
      }
    },
    end: () => {
      dragging = null;
    },
  });

  // hovering a mark highlights its segment in the text, hovering the text highlights the marks
  overlay.root.addEventListener("pointerover", (event) => {
    const target = parseTarget(event.target);

    if (target !== null && dragging === null && hovered !== target.segment) {
      hovered = target.segment;

      render();
    }
  });

  textBox.addEventListener("pointerover", (event) => {
    const span = (event.target as Element).closest("[data-index]");

    const index = span === null ? -1 : Number(span.getAttribute("data-index"));

    if (index !== hovered && dragging === null) {
      hovered = index;

      render();
    }
  });

  function load(d: string): boolean {
    try {
      source = parsePath(d);
    } catch (error) {
      wrapper.setAttribute("data-error", "");

      input.setAttribute("aria-invalid", "true");

      errorBox.textContent = error instanceof Error ? error.message : String(error);

      return false;
    }

    wrapper.removeAttribute("data-error");

    input.removeAttribute("aria-invalid");

    errorBox.textContent = "";

    path = source;

    changes = [];

    hovered = -1;

    render();

    return true;
  }

  input.addEventListener("input", () => load(input.value));

  let playing = false;

  async function play(demo: Demo): Promise<void> {
    if (playing) {
      return;
    }

    playing = true;

    input.value = demo.d;

    load(demo.d);

    noteBox.textContent = demo.note;

    const start = (toAbsolute(path)[demo.segment] as unknown as Record<string, Point>)[demo.role];

    const steps = 24;

    hovered = demo.segment;

    for (let step = 1; step <= steps; step += 1) {
      movePoint(source, demo.segment, demo.role, {
        x: start.x + ((demo.to.x - start.x) * step) / steps,
        y: start.y + ((demo.to.y - start.y) * step) / steps,
      });

      await new Promise((resolve) => requestAnimationFrame(resolve));
    }

    movePoint(source, demo.segment, demo.role, demo.to);

    demoBox.setAttribute("data-played", demo.id);

    playing = false;
  }

  demoBox.replaceChildren(
    ...demos.map((demo) => {
      const button = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `pd-demo-${demo.id}` }, [`▶ ${demo.label}`]);

      button.addEventListener("click", () => play(demo));

      return button;
    }),
  );

  input.value = TAB;

  load(TAB);
});
