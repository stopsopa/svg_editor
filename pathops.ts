/** Case study of pathops.lib.ts. */
import { fromAbsolute, toAbsoluteSegments, type BezierPath } from "./bezier.lib.ts";
import { parsePath, toAbsolute, writePath } from "./pathdata.lib.ts";
import { flattenPath, joinSubpaths, splitAt } from "./pathops.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const load = (d: string): BezierPath =>
  fromAbsolute(toAbsolute(parsePath(d)), { angleToleranceDeg: 2, lengthTolerancePct: 2 });

const line = `fill="none" stroke="#1a73e8" stroke-width="2"`;

const set =
  (d: string | BezierPath) =>
  (root: SVGSVGElement): void =>
    root.querySelector("path")?.setAttribute("d", typeof d === "string" ? d : writePath(toAbsoluteSegments(d), 2).d);

const LINES = "M10 15 L45 15 M90 45 L52 22";

const CIRCLE = "M75 30 A25 25 0 1 1 25 30 A25 25 0 1 1 75 30 Z";

const TRIANGLE = "M20 50 L50 8 L80 50 Z";

startToolPage({
  slug: "pathops",
  text: svgOf(
    `<path id="wave" d="M6 20 C6 8 20 8 20 20 S34 32 34 20 S48 8 48 20" ${line}/><path id="many" d="M58 34 L64 34 L70 34 L76 34 L82 34 L88 34 L88 10" fill="none" stroke="#188038" stroke-width="2"/><path id="other" d="M10 50 H40" fill="none" stroke="#d93025" stroke-width="2"/>`,
  ),
  tools: ["select", "node"],
  side: "properties",
  cards: () => [
    markupCard(
      "Z1",
      "The right line was drawn from the other side. Its end is close, its beginning is far.",
      "Joined in the order of drawing: the new line goes across the picture.",
      {
        markup: `<path d="${LINES}" ${line}/>`,
        button: "join",
        naive: set("M10 15 L45 15 L90 45 L52 22"),
        fixed: set(joinSubpaths(load(LINES), 0, 1)),
      },
    ),
    markupCard(
      "Z2",
      "Every curve is replaced by four lines, whether it is a small corner or a big circle.",
      "The number of lines has to depend on how far they are from the curve.",
      {
        markup: `<path d="${CIRCLE}" ${line}/>`,
        button: "flatten",
        naive: set("M75 30 L67.7 47.7 L50 55 L32.3 47.7 L25 30 L32.3 12.3 L50 5 L67.7 12.3 Z"),
        fixed: set(flattenPath(load(CIRCLE), 0.1)),
      },
    ),
    markupCard(
      "Z3",
      "A closed triangle is opened at the top. The side drawn by z is not written anywhere as a line.",
      "Three sides before, two after.",
      {
        markup: `<path d="${TRIANGLE}" ${line}/>`,
        button: "split at the top",
        naive: set("M50 8 L80 50 M20 50 L50 8"),
        fixed: set(splitAt(load(TRIANGLE), { sub: 0, index: 1 })),
      },
    ),
  ],
});
