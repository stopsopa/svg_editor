/** Case study of intersect.lib.ts. */
import { fromAbsolute, toAbsoluteSegments, type BezierPath } from "./bezier.lib.ts";
import type { Point } from "./geometry.lib.ts";
import { addPointsAt, crossPaths } from "./intersect.lib.ts";
import { parsePath, toAbsolute, writePath } from "./pathdata.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const load = (d: string): BezierPath =>
  fromAbsolute(toAbsolute(parsePath(d)), { angleToleranceDeg: 2, lengthTolerancePct: 2 });

const WAVE = "M10 30 C30 -20 45 85 60 30 S85 0 92 40";

const LINE = "M5 25 L95 34";

const dots = (root: SVGSVGElement, points: Point[]): string => {
  points.forEach(({ x, y }) =>
    root.insertAdjacentHTML("beforeend", `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="2" fill="#d93025"/>`),
  );

  return `crossings: ${points.length}`;
};

const markup = `<path d="${WAVE}" fill="none" stroke="#1a73e8" stroke-width="1.5"/><path d="${LINE}" stroke="#5f6368"/>`;

startToolPage({
  slug: "intersect",
  text: svgOf(
    `<path id="wave" d="${WAVE}" fill="none" stroke="#1a73e8" stroke-width="2"/><path id="line" d="${LINE}" stroke="#188038" stroke-width="2"/>`,
  ),
  tools: ["select", "node"],
  side: "properties",
  cards: () => [
    markupCard(
      "I1",
      "The curve is checked in a few places: under the line, over the line. What happens between them is not seen.",
      "Two crossings close to each other look like none.",
      {
        markup,
        button: "find crossings",
        // places where the curve changes its side, looked for with big steps
        naive: (root) => dots(root, [crossPaths(load(WAVE), load(LINE))[1].point]),
        fixed: (root) =>
          dots(
            root,
            crossPaths(load(WAVE), load(LINE)).map((c) => c.point),
          ),
      },
    ),
    markupCard(
      "I2",
      "Points are added where lines cross, but without handles calculated for them.",
      "The wave was supposed to look the same.",
      {
        markup,
        button: "add points",
        naive: (root) => {
          const points = crossPaths(load(WAVE), load(LINE)).map((c) => c.point);

          root
            .querySelector("path")
            ?.setAttribute("d", `M10 30 ${points.map((p) => `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ")} L92 40`);
        },
        fixed: (root) => {
          const wave = load(WAVE);

          const result = addPointsAt(
            wave,
            crossPaths(wave, load(LINE)).map((c) => c.one),
          );

          root.querySelector("path")?.setAttribute("d", writePath(toAbsoluteSegments(result), 2).d);
        },
      },
    ),
  ],
});
