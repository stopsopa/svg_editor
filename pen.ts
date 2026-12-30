/** Case study of pen.lib.ts and of the pen in draw.controller.ts. */
import { toAbsoluteSegments } from "./bezier.lib.ts";
import { writePath } from "./pathdata.lib.ts";
import { penReduce, penStart, type PenEvent } from "./pen.lib.ts";
import { markupCard, startToolPage, svgOf } from "./toolpage.ts";

const press = (x: number, y: number, onFirst = false): PenEvent => ({ type: "press", at: { x, y }, onFirst });

const drag = (x: number, y: number): PenEvent => ({ type: "drag", at: { x, y } });

const release: PenEvent = { type: "release" };

const play = (...events: PenEvent[]): string => {
  const { done } = events.reduce(penReduce, penStart());

  return done ? writePath(toAbsoluteSegments(done), 2).d : "";
};

const line = `fill="none" stroke="#202124" stroke-width="2"`;

const draw =
  (d: string) =>
  (root: SVGSVGElement): string => {
    root.querySelector("path")?.setAttribute("d", d);

    return `commands: ${d.replace(/[^a-z]/gi, "")}`;
  };

startToolPage({
  slug: "pen",
  text: svgOf(`<path id="start" d="M10 45 L25 20" ${line}/>`),
  tools: ["select", "pen", "node"],
  tool: "pen",
  side: "shortcuts",
  cards: () => [
    markupCard(
      "N1",
      "Three simple clicks. During each one the mouse moved by one pixel, and it was taken for pulling out handles.",
      "It looks like corners, but there are handles 0.3 long. The next edit of a point will be a surprise.",
      {
        markup: `<path ${line} d=""/>`,
        button: "3 clicks",
        naive: draw(
          play(
            press(10, 50),
            drag(10.3, 50),
            release,
            press(50, 10),
            drag(50.2, 10.1),
            release,
            press(90, 50),
            drag(90, 50.3),
            release,
            { type: "enter" },
          ),
        ),
        fixed: draw(play(press(10, 50), release, press(50, 10), release, press(90, 50), release, { type: "enter" })),
      },
    ),
    markupCard(
      "N2",
      "The path is closed with a drag. Only the arriving side of the first point should bend, the curve drawn at the beginning is ready.",
      "The first curve was drawn long ago and it changes at the last moment.",
      {
        markup: `<path ${line} d="M20 45 C20 10 80 10 80 45 L50 55"/>`,
        button: "close with a drag",
        naive: draw("M20 45 C5 30 80 10 80 45 L50 55 C50 55 35 60 20 45 Z"),
        fixed: draw(
          play(
            press(20, 45),
            drag(20, 10),
            release,
            press(80, 45),
            drag(80, 80),
            release,
            press(50, 55),
            release,
            press(20, 45, true),
            drag(5, 30),
            release,
          ),
        ),
      },
    ),
    markupCard(
      "N3",
      "The last point was double clicked out of habit. There are two points in one place and a line without length between them.",
      "Nothing to see, but round ends and arrows are drawn in random directions, and the point has to be deleted twice.",
      {
        markup: `<path ${line} d=""/>`,
        button: "double click",
        naive: draw("M10 50L50 10L90 50L90 50"),
        fixed: draw(
          play(press(10, 50), release, press(50, 10), release, press(90, 50), release, press(90, 50), release, {
            type: "enter",
          }),
        ),
      },
    ),
  ],
});
