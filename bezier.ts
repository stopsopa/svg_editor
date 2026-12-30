/**
 * Case study of bezier.lib.ts and bezier.controller.ts: editing one path, standalone.
 */
import { bezierShortcuts, mountBezier, type BezierController } from "./bezier.controller.ts";
import * as lib from "./bezier.lib.ts";
import { byTestId, escapeHtml, startPage } from "./common.ts";
import type { Config } from "./config.ts";
import { mountGallery, type Card, type Mode } from "./gallery.ts";
import { formatNumber, lerp, type Point } from "./geometry.lib.ts";
import { mountOverlay } from "./overlay.lib.ts";
import { parsePath, toAbsolute, writePath } from "./pathdata.lib.ts";
import { demoPath, differentFrom, mountEditCard, pathHtml } from "./pathview.ts";
import { createShortcuts, isMac } from "./shortcuts.lib.ts";
import { renderShortcuts } from "./shortcuts.view.ts";
import { vanillaTabs } from "./ui/vanilla-tabs.ts";

const EXAMPLES: Record<string, { d: string; transform?: string }> = {
  wave: { d: "M20 100 C20 40 80 40 100 100 S180 160 200 100 L260 60" },
  tab: { d: "M40 40 h160 v80 a30 30 0 0 1 -30 30 H40 z" },
  heart: { d: "M150 170 C40 100 60 30 110 30 C130 30 145 45 150 60 C155 45 170 30 190 30 C240 30 260 100 150 170 Z" },
  "in a group": { d: "M5 5 q20 -10 40 0 t40 0 v30 H5 z", transform: "translate(60 40) rotate(12) scale(2 3)" },
};

const VOCABULARY = [
  ["Anchor point", "node, path point", "A point the curve passes through."],
  ["Control point", "handle, bezier handle", "Controls direction and curvature of the curve."],
  ["Incoming handle", "in handle", "Controls the curve approaching the anchor."],
  ["Outgoing handle", "out handle", "Controls the curve leaving the anchor."],
  ["Handle endpoint", "control handle point", "The actual position of a control point."],
  ["Handle line", "tangent handle line", "Line connecting an anchor to its handle."],
  ["Symmetric", "mirrored handles", "In one line, equal lengths. Moving one mirrors the other."],
  ["Smooth", "aligned handles", "In one line, lengths can differ."],
  ["Corner", "independent handles, cusp", "No relation. The only type possible when a handle is missing."],
];

// every function exported by the lib has to be here, checked by bezier.e2e.ts
const API: Record<string, string> = {
  inferNodeType: "estimates the type from positions of handles, with tolerance",
  fromAbsolute: "geometry from pathdata.lib → anchors",
  toAbsoluteSegments: "anchors → geometry for pathdata.lib",
  anchorOf: "anchor by its address",
  neighbours: "previous and next anchor, null at the ends of an open path",
  canHaveHandle: "is there a segment on this side, and is it not an arc",
  moveAnchors: "moves anchors together with their handles",
  moveHandle: "moves a handle, the other one follows according to the type",
  removeHandle: "this side becomes straight, the anchor a corner",
  setNodeType: "changes the type and places handles so that it is true",
  toggleSharp: "no handles ↔ symmetric handles",
  curvesTo: "curves drawn between the previous anchor and this one",
  nearestSegment: "the place on the path closest to a point",
  insertAnchor: "new anchor, the shape stays the same",
  removeAnchors: "deletes anchors, neighbours get connected",
  closeSubpath: "connects the last anchor with the first",
  openSubpath: "removes the closing segment",
  arcToCurves: "elliptical arc → curves with handles, one-way",
  reverse: "changes the direction of drawing",
};

function createCards(config: Config): Card[] {
  const load = (d: string): lib.BezierPath => lib.fromAbsolute(toAbsolute(parsePath(d)), config.nodeType);

  const save = (path: lib.BezierPath, decimals = 1): string => writePath(lib.toAbsoluteSegments(path), decimals).d;

  const ref = { sub: 0, index: 1 };

  const wave = "M10 30 C10 15 25 15 35 30 C45 45 60 45 60 30 L100 30";

  const bend = (t: number): Point => ({ x: 45 + 3 * t, y: 45 - 33 * t });

  const naiveBend = (t: number): string =>
    `M10 30 C10 15 25 15 35 30 C${formatNumber(bend(t).x, 1)} ${formatNumber(bend(t).y, 1)} 60 45 60 30 L100 30`;

  const goodBend = (t: number): string => save(lib.moveHandle(load(wave), ref, "out", bend(t)));

  const arch = "M10 50 C10 0 100 0 100 50";

  const middle = lerp({ x: 10, y: 50 }, { x: 100, y: 50 }, 0.5);

  const naiveInsert = `M10 50 C10 0 ${middle.x} 12.5 ${middle.x} 12.5 C${middle.x} 12.5 100 0 100 50`;

  const goodInsert = save(lib.insertAnchor(load(arch), ref, 0.5).path);

  const live = (stage: HTMLElement, d: string, options: Config): (() => void) => {
    const overlay = mountOverlay(stage);

    overlay.artwork.innerHTML = `<svg viewBox="0 0 120 80" style="width: 100%; height: 100%"><path data-testid="path"
      fill="none" stroke="#202124" stroke-width="2" vector-effect="non-scaling-stroke" d="${d}"/></svg>`;

    const bezier = mountBezier(overlay, overlay.artwork.querySelector("path") as SVGPathElement, options);

    return () => {
      bezier.destroy();

      overlay.destroy();
    };
  };

  const exact = (mode: Mode): Config => ({
    ...config,
    nodeType: mode === "naive" ? { angleToleranceDeg: 0, lengthTolerancePct: 0 } : config.nodeType,
  });

  const shaky = (mode: Mode): Config => ({
    ...config,
    pointer: { clickTolerancePx: mode === "naive" ? 0 : config.pointer.clickTolerancePx },
  });

  return [
    {
      id: "B1",
      text: "The anchor is smooth. When one handle moves and the other doesn't follow, the line breaks at the anchor.",
      mount: (stage, mode) =>
        mountEditCard(stage, mode, {
          viewBox: "0 0 120 60",
          before: wave,
          naive: () => naiveBend(1),
          fixed: () => goodBend(1),
          expected: goodBend(1),
          button: "move the handle",
        }),
      demo: {
        seconds: 5,
        viewBox: "0 0 120 60",
        frame: (t) => {
          const p = bend(t);

          return {
            svg: `<path d="${goodBend(t)}" fill="none" stroke="#ceead6" stroke-width="7"/>${demoPath(naiveBend(t))}
              <path d="M25 15L35 30L${p.x} ${p.y}" stroke="#1a73e8" fill="none"/>`,
            code: `C10 15 25 15 35 30 C<mark>${p.x.toFixed(1)} ${p.y.toFixed(1)}</mark> 60 45 60 30`,
            text: "Blue: both handles. Only one of them moves, they are not in one line any more. Green: what a smooth anchor should do.",
          };
        },
      },
    },
    {
      id: "B2",
      text: "Adding a point is not supposed to change anything. A point without calculated handles flattens the curve.",
      mount: (stage, mode) =>
        mountEditCard(stage, mode, {
          viewBox: "0 0 120 60",
          before: arch,
          naive: () => naiveInsert,
          fixed: () => goodInsert,
          expected: arch,
          button: "add a point",
        }),
      demo: {
        seconds: 5,
        viewBox: "0 0 120 60",
        frame: (t) => ({
          svg: `<path d="${arch}" fill="none" stroke="#ceead6" stroke-width="7"/>${demoPath(t < 0.35 ? arch : t < 0.7 ? naiveInsert : goodInsert)}`,
          code:
            t < 0.35
              ? arch
              : t < 0.7
                ? `naive: <mark>${naiveInsert}</mark>`
                : `split of the curve: <mark>${goodInsert}</mark>`,
          text: "The curve has to be split: both halves get new handles lying exactly on the old shape (de Casteljau).",
        }),
      },
    },
    {
      id: "B3",
      text: "Numbers in the file are rounded, so handles are never perfectly in line. This anchor should be ◆ symmetric.",
      mount: (stage, mode) => live(stage, "M15 60 C15 30 38.1 30.1 60 30 C81.9 29.8 105 30 105 60", exact(mode)),
      demo: {
        seconds: 4,
        viewBox: "0 0 120 60",
        frame: (t) => ({
          svg: `${demoPath("M15 50 C15 20 38.1 20.1 60 20 C81.9 19.8 105 20 105 50")}<path d="M38.1 20.1L81.9 19.8" stroke="#1a73e8"/>`,
          code: `C15 20 <mark>38.1 20.1</mark> 60 20 C<mark>81.9 19.8</mark> 105 20`,
          text:
            t < 0.5 ? "0.1 of difference…" : "…and without tolerance it is a corner. The next drag breaks the line.",
        }),
      },
    },
    {
      id: "B4",
      text: "A hand always trembles a little. Click a point to select it: a movement of 2px must not be an edit.",
      mount: (stage, mode) => live(stage, "M20 60 L60 20 L100 60", shaky(mode)),
      demo: {
        seconds: 3,
        viewBox: "0 0 120 60",
        frame: (t) => {
          const x = 60 + 1.5 * Math.sin(t * 20);

          return {
            svg: demoPath(`M20 50 L${x} 15 L100 50`),
            code: `L<mark>${x.toFixed(1)}</mark> 15`,
            text: "The user only wanted to select the point.",
          };
        },
      },
    },
  ];
}

function mountPlayground(config: Config): void {
  const stage = byTestId("playground");

  const overlay = mountOverlay(stage);

  const code = byTestId("code");

  const info = byTestId("info");

  const arc = byTestId<HTMLButtonElement>("arc");

  const close = byTestId<HTMLButtonElement>("close");

  const buttons = [...byTestId("types").querySelectorAll<HTMLButtonElement>("button")];

  let bezier: BezierController | null = null;

  let element: SVGPathElement;

  let before = "";

  const show = (): void => {
    const d = element.getAttribute("d") as string;

    code.innerHTML = `d="${pathHtml(d, differentFrom(before, d))}"`;
  };

  function showSelection(): void {
    const path = bezier?.path() || [];

    const refs = bezier?.selected() || [];

    const anchors = refs.map((r) => lib.anchorOf(path, r));

    const types = new Set(anchors.map((a) => a.type));

    buttons.forEach((button) => {
      button.classList.toggle("secondary", !(types.size === 1 && types.has(button.dataset.type as lib.NodeType)));

      button.disabled = refs.length === 0;
    });

    arc.disabled = !anchors.some((a) => a.arc);

    close.disabled = refs.length === 0;

    const handles = anchors.length === 1 ? Number(anchors[0].in !== null) + Number(anchors[0].out !== null) : 0;

    info.textContent =
      anchors.length === 0
        ? "click a point"
        : anchors.length === 1
          ? `${anchors[0].type} · ${handles} handle${handles === 1 ? "" : "s"}`
          : `${anchors.length} points · ${types.size === 1 ? [...types][0] : "mixed"}`;
  }

  function open(name: string): void {
    const { d, transform = "" } = EXAMPLES[name];

    bezier?.destroy();

    overlay.artwork.innerHTML = `<svg viewBox="0 0 300 200" style="width: 100%; height: 100%"><g transform="${transform}">
      <path data-testid="path" fill="#1a73e811" stroke="#202124" stroke-width="2" vector-effect="non-scaling-stroke" d="${d}"/></g></svg>`;

    element = overlay.artwork.querySelector("path") as SVGPathElement;

    before = d;

    bezier = mountBezier(overlay, element, config, {
      onChange: show,
      onCommit: () => (before = element.getAttribute("d") as string),
      onSelect: showSelection,
    });

    show();

    showSelection();
  }

  for (const name of Object.keys(EXAMPLES)) {
    const button = document.createElement("button");

    button.type = "button";

    button.className = "secondary";

    button.textContent = name;

    button.dataset.testid = `example-${name.replaceAll(" ", "-")}`;

    button.addEventListener("click", () => open(name));

    byTestId("examples").append(button);
  }

  buttons.forEach((button) =>
    button.addEventListener("click", () => bezier?.setType(button.dataset.type as lib.NodeType)),
  );

  arc.addEventListener("click", () => {
    const ref = bezier?.selected().find((r) => lib.anchorOf(bezier?.path() as lib.BezierPath, r).arc);

    if (ref) {
      bezier?.apply((path) => lib.arcToCurves(path, ref));
    }
  });

  close.addEventListener("click", () => {
    const sub = bezier?.selected()[0]?.sub;

    if (sub !== undefined) {
      bezier?.apply((path) => (path[sub].closed ? lib.openSubpath(path, sub) : lib.closeSubpath(path, sub)));
    }
  });

  // click on an empty place
  stage.addEventListener("pointerdown", () => {
    stage.focus();

    bezier?.select([]);
  });

  overlay.svg.addEventListener("pointerdown", () => stage.focus());

  // buttons take the focus, keys should still work on the drawing after using them
  document.querySelector(".bezier-tools")?.addEventListener("click", () => stage.focus());

  const shortcuts = createShortcuts({
    mac: isMac(),
    active: () => (stage.contains(document.activeElement) ? ["canvas", "node"] : []),
    target: document,
  });

  shortcuts.register(bezierShortcuts(() => bezier, config));

  renderShortcuts(byTestId("shortcuts"), shortcuts.list(), ["node"]);

  open("wave");
}

startPage("bezier", (config) => {
  const row = (cells: string[]): string => `<tr>${cells.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`;

  byTestId("vocabulary").innerHTML = VOCABULARY.map(row).join("");

  byTestId("api").innerHTML = Object.entries(API).map(row).join("");

  vanillaTabs.autoenable();

  mountPlayground(config);

  mountGallery(byTestId("gallery"), "bezier", createCards(config));

  Object.assign(window, { exportedByLib: Object.keys(lib) });
});
