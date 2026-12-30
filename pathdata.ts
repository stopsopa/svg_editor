/**
 * Case study of pathdata.lib.ts: why commands should stay as they were written, live comparison with rewriting
 * everything, and ways of breaking a path by editing its text carelessly.
 */
import { mountBezier } from "./bezier.controller.ts";
import { byTestId, startPage } from "./common.ts";
import type { Config } from "./config.ts";
import { mountGallery, type Card } from "./gallery.ts";
import { add, type Point } from "./geometry.lib.ts";
import { mountOverlay, svgElement } from "./overlay.lib.ts";
import { parsePath, toAbsolute, writeNormalised, writePath, type Absolute, type WrittenPath } from "./pathdata.lib.ts";
import { demoPath, differentFrom, mountEditCard, pathHtml, segmentOutline, type EditCard } from "./pathview.ts";

const TAB = "M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z";

/** point at the end of a segment is moved, together with its handles */
function moved(d: string, index: number, delta: Point): Absolute[] {
  return toAbsolute(parsePath(d)).map((s, i) => {
    if (i === index) {
      return { ...s, to: add(s.to, delta), ...(s.type === "C" ? { c2: add(s.c2, delta) } : {}) } as Absolute;
    }

    return i === index + 1 && s.type === "C" ? { ...s, c1: add(s.c1, delta) } : s;
  });
}

const keep = (d: string, index: number, delta: Point): string => writePath(moved(d, index, delta), 1).d;

function createCards(): Card[] {
  const edit = (
    id: string,
    text: string,
    d: string,
    viewBox: string,
    index: number,
    delta: Point,
    naive: (delta: Point) => string,
    note: string,
  ): Card => {
    const fixed = (part = delta): string => keep(d, index, part);

    const card: EditCard = {
      viewBox,
      before: d,
      naive: () => naive(delta),
      fixed: () => fixed(),
      expected: fixed(),
      button: "move the point",
    };

    return {
      id,
      text,
      mount: (stage, mode) => mountEditCard(stage, mode, card),
      demo: {
        seconds: 5,
        viewBox,
        frame: (t) => {
          const part = { x: Math.round(delta.x * t * 10) / 10, y: Math.round(delta.y * t * 10) / 10 };

          const after = naive(part);

          const html = pathHtml(after, differentFrom(d, after)).replace(
            /<span[^>]*changed[^>]*>(.*?)<\/span>/g,
            "<mark>$1</mark>",
          );

          return {
            svg: `<path d="${fixed(part)}" fill="none" stroke="#ceead6" stroke-width="7"/>${demoPath(after)}`,
            code: `d="${html}"`,
            text: note,
          };
        },
      },
    };
  };

  return [
    edit(
      "R1",
      "One point moved, every piece of the text is different. No way to see what was really edited.",
      TAB,
      "0 0 120 60",
      1,
      { x: 5, y: 0 },
      (delta) => writeNormalised(moved(TAB, 1, delta), 3),
      "The shape is correct, but the text was written from scratch.",
    ),
    edit(
      "R2",
      "The corner was a real circle with radius 10. After the edit it is a curve, there is no radius to change any more.",
      "M10 50 V30 A20 20 0 0 1 30 10 H100",
      "0 0 120 60",
      3,
      { x: 10, y: 0 },
      (delta) => writeNormalised(moved("M10 50 V30 A20 20 0 0 1 30 10 H100", 3, delta), 3),
      "The arc was not even touched, only the end of the line next to it.",
    ),
    edit(
      "R3",
      "Relative commands are measured from the previous point. Change one, and everything after it moves too.",
      "M10 30 l20 -20 l20 20 l20 -20 l20 20",
      "0 0 120 60",
      1,
      { x: 6, y: 14 },
      (delta) => `M10 30 l${20 + delta.x} ${-20 + delta.y} l20 20 l20 -20 l20 20`,
      "Only the first l was changed. Without correcting the next one the rest of the line travels along.",
    ),
    edit(
      "R4",
      "S takes its first handle from the curve before it. Edit that curve and the next one changes on its own.",
      "M10 30 C10 10 40 10 40 30 S70 50 70 30",
      "0 0 120 60",
      1,
      { x: 0, y: 0 },
      () => "M10 30 C10 10 20 0 40 30 S70 50 70 30",
      "The handle of the first curve moved. S mirrors it, so the second curve bends although nobody touched it.",
    ),
  ].map((card) => {
    if (card.id !== "R4") {
      return card;
    }

    // here a handle is edited, not a point
    const d = "M10 30 C10 10 40 10 40 30 S70 50 70 30";

    const edited = (t: number): Absolute[] =>
      toAbsolute(parsePath(d)).map((s, i) =>
        i === 1 && s.type === "C" ? { ...s, c2: { x: 40 - 20 * t, y: 10 - 10 * t } } : s,
      );

    const careless = (t: number): string => `M10 30 C10 10 ${40 - 20 * t} ${10 - 10 * t} 40 30 S70 50 70 30`;

    const correct = (t: number): string => writePath(edited(t), 1).d;

    return {
      ...card,
      mount: (stage: HTMLElement, mode: "naive" | "fixed") =>
        mountEditCard(stage, mode, {
          viewBox: "0 0 120 60",
          before: d,
          naive: () => careless(1),
          fixed: () => correct(1),
          expected: correct(1),
          button: "move the handle",
        }),
      demo: {
        seconds: 5,
        viewBox: "0 0 120 60",
        frame: (t: number) => ({
          svg: `<path d="${correct(t)}" fill="none" stroke="#ceead6" stroke-width="7"/>${demoPath(careless(t))}`,
          code: `M10 30 C10 10 <mark>${(40 - 20 * t).toFixed(1)} ${(10 - 10 * t).toFixed(1)}</mark> 40 30 S70 50 70 30`,
          text: "S mirrors the handle of the previous curve, so the second curve bends although its text is the same.",
        }),
      },
    };
  });
}

function mountPlayground(config: Config): void {
  const overlay = mountOverlay(byTestId("playground"));

  overlay.artwork.innerHTML = `<svg viewBox="0 0 120 60" style="width: 100%; height: 100%">
    <path data-testid="path" fill="#1a73e811" stroke="#202124" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;

  const path = overlay.artwork.querySelector("path") as SVGPathElement;

  const source = byTestId<HTMLInputElement>("source");

  const kept = byTestId("kept");

  const normalised = byTestId("normalised");

  const log = byTestId("log");

  // text before the current drag: everything different from it is marked
  let before = TAB;

  let hovered: number | null = null;

  path.setAttribute("d", TAB);

  function show(changes: WrittenPath["changes"] = []): void {
    const d = path.getAttribute("d") as string;

    if (document.activeElement !== source) {
      source.value = d;
    }

    kept.innerHTML = pathHtml(d, differentFrom(before, d));

    const rewritten = writeNormalised(toAbsolute(parsePath(d)), 3);

    normalised.innerHTML = pathHtml(rewritten, d === before ? undefined : differentFrom(before, rewritten));

    if (changes.length > 0) {
      log.textContent = changes.map((c) => c.rule).join(" · ");
    }
  }

  const bezier = mountBezier(overlay, path, config, { onChange: ({ changes }) => show(changes) });

  overlay.canvas.addEventListener("pointerdown", () => (before = path.getAttribute("d") as string), { capture: true });

  overlay.layer("guides", (g) => {
    if (hovered !== null) {
      const highlight = svgElement("path", {
        d: segmentOutline(path.getAttribute("d") as string, hovered),
        fill: "none",
        stroke: "#fbbc04",
        "stroke-width": 6,
        "stroke-opacity": 0.6,
        "vector-effect": "non-scaling-stroke",
        "data-testid": "highlight",
      });

      const matrix = path.getScreenCTM() as DOMMatrix;

      const shift = overlay.toOverlay({ x: matrix.e, y: matrix.f });

      highlight.setAttribute(
        "transform",
        `matrix(${matrix.a} ${matrix.b} ${matrix.c} ${matrix.d} ${shift.x} ${shift.y})`,
      );

      g.append(highlight);
    }
  });

  kept.addEventListener("pointerover", (event) => {
    const segment = (event.target as HTMLElement).closest<HTMLElement>("[data-segment]");

    hovered = segment ? Number(segment.dataset.segment) : null;

    overlay.redraw();
  });

  kept.addEventListener("pointerleave", () => {
    hovered = null;

    overlay.redraw();
  });

  source.addEventListener("input", () => {
    const wrapper = source.parentElement as HTMLElement;

    try {
      parsePath(source.value);
    } catch (error) {
      wrapper.toggleAttribute("data-error", true);

      byTestId("source-error").textContent = (error as Error).message;

      return;
    }

    wrapper.toggleAttribute("data-error", false);

    before = source.value;

    path.setAttribute("d", source.value);

    bezier.reload();

    show();
  });

  show();
}

startPage("pathdata", (config) => {
  mountPlayground(config);

  mountGallery(byTestId("gallery"), "pathdata", createCards());
});
