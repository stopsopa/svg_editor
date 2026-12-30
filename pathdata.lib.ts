/**
 * Editing of the "d" attribute which keeps commands as they were written.
 *
 * The simple way of building an editor is to convert a path to absolute M L C Z and write that back. The picture is the
 * same, but moving one point rewrites the whole attribute: arcs become approximations, "h80" stops meaning horizontal.
 * Here only segments which have to change are written again, everything else stays character for character.
 *
 * Three steps:
 *   1. parsePath(d)        text -> segments, each one remembers its own piece of the text
 *   2. toAbsolute(...)     segments -> geometry in absolute coordinates, tools change this
 *   3. writePath(...)      geometry -> text. For each segment: does its old text, read in the new place, still give
 *                          the wanted geometry? Yes: the text stays. No: written again in its own command when it can
 *                          express the geometry, in a more general one (h -> l, s -> c, t -> q -> c) when it can't
 *
 * All rules of the plan (locality, compensation of relative commands, expanding of S and T) are results of step 3,
 * there is no separate code for them. Pure, no DOM.
 */
import { arcToCubics, distance, formatNumber, lerp, type Cubic, type Point } from "./geometry.lib.ts";

export type Segment = {
  letter: string; // command in effect, also when it was not written (repeated command)
  args: number[];
  text: string; // exact piece of d, up to the beginning of the next segment
  implicit: boolean; // true: letter is not in the text
};

export type Arc = { rx: number; ry: number; rotation: number; large: boolean; sweep: boolean };

type Geometry =
  | { type: "M" | "L" | "Z"; to: Point }
  | { type: "C"; c1: Point; c2: Point; to: Point }
  | { type: "A"; arc: Arc; to: Point };

/** Geometry in absolute coordinates. Q and T are given as cubic curves (they are exactly equal) */
export type Absolute = Geometry & {
  source?: Segment; // text it comes from, missing for new segments
  was?: Geometry; // geometry before editing
};

export type WrittenPath = {
  d: string;
  /** what happened to segments which had to be written: piece of d and the rule used */
  changes: { index: number; start: number; end: number; rule: string }[];
};

const COUNTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Differences smaller than this are noise of floating point numbers, not an edit */
const EPSILON = 1e-6;

/** Digits used where a point has to stay in place exactly (compensation of relative commands) */
const EXACT = 8;

export function parsePath(d: string): Segment[] {
  const segments: Segment[] = [];

  let i = 0;

  let begin = 0; // beginning of the text of the current segment

  const skip = (pattern: RegExp): void => {
    while (i < d.length && pattern.test(d[i])) {
      i += 1;
    }
  };

  const fail = (what: string): never => {
    throw new Error(`path: ${what} at position ${i}: "${d.slice(i, i + 10)}"`);
  };

  const number = (flag: boolean): number => {
    const pattern = flag ? /[01]/y : /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;

    pattern.lastIndex = i;

    const found = pattern.exec(d);

    if (found === null) {
      return fail(flag ? "expected flag 0 or 1" : "expected number");
    }

    i += found[0].length;

    return Number(found[0]);
  };

  skip(/\s/);

  while (i < d.length) {
    if (!/[a-zA-Z]/.test(d[i]) || !Object.hasOwn(COUNTS, d[i].toUpperCase())) {
      fail("expected command");
    }

    let letter = d[i];

    if (segments.length === 0 && letter.toUpperCase() !== "M") {
      fail("path has to begin with M");
    }

    i += 1;

    let implicit = false;

    const count = COUNTS[letter.toUpperCase()];

    do {
      const args: number[] = [];

      for (let k = 0; k < count; k += 1) {
        skip(k === 0 && !implicit ? /\s/ : /[\s,]/);

        args.push(number(letter.toUpperCase() === "A" && (k === 3 || k === 4)));
      }

      skip(/[\s,]/);

      segments.push({ letter, args, text: d.slice(begin, i), implicit });

      begin = i;

      implicit = true;

      // numbers after "m" which don't have their own command are lines
      letter = letter === "M" ? "L" : letter === "m" ? "l" : letter;
    } while (count > 0 && i < d.length && /[-+.\d]/.test(d[i]));
  }

  return segments;
}

const mirror = (p: Point, centre: Point): Point => ({ x: 2 * centre.x - p.x, y: 2 * centre.y - p.y });

const near = (p: Point, q: Point, tolerance = EPSILON): boolean => distance(p, q) <= tolerance;

/** Where the pen is, and control points of the previous segment, which S and T depend on */
type State = { at: Point; start: Point; cubic: Point | null; quadratic: Point | null };

const begin = (): State => ({ at: { x: 0, y: 0 }, start: { x: 0, y: 0 }, cubic: null, quadratic: null });

const fromQuadratic = (from: Point, q: Point, to: Point) => ({ c1: lerp(from, q, 2 / 3), c2: lerp(to, q, 2 / 3) });

/** Reads one segment being in given state. The state is moved to its end */
function read({ letter, args }: Pick<Segment, "letter" | "args">, state: State): Geometry {
  const { at, start } = state;

  const relative = letter !== letter.toUpperCase();

  const origin = relative ? at : { x: 0, y: 0 };

  const point = (i: number): Point => ({ x: origin.x + args[i], y: origin.y + args[i + 1] });

  const type = letter.toUpperCase();

  let cubic: Point | null = null;

  let quadratic: Point | null = null;

  let result: Geometry;

  switch (type) {
    case "M":
      result = { type, to: point(0) };

      state.start = result.to;

      break;
    case "H":
      result = { type: "L", to: { x: origin.x + args[0], y: at.y } };

      break;
    case "V":
      result = { type: "L", to: { x: at.x, y: origin.y + args[0] } };

      break;
    case "C":
      result = { type, c1: point(0), c2: point(2), to: point(4) };

      cubic = result.c2;

      break;
    case "S":
      result = { type: "C", c1: state.cubic ? mirror(state.cubic, at) : at, c2: point(0), to: point(2) };

      cubic = result.c2;

      break;
    case "Q":
    case "T": {
      const q = type === "Q" ? point(0) : state.quadratic ? mirror(state.quadratic, at) : at;

      const to = point(type === "Q" ? 2 : 0);

      result = { type: "C", ...fromQuadratic(at, q, to), to };

      quadratic = q;

      break;
    }
    case "A":
      result = {
        type,
        arc: { rx: args[0], ry: args[1], rotation: args[2], large: args[3] === 1, sweep: args[4] === 1 },
        to: point(5),
      };

      break;
    case "Z":
      result = { type, to: start };

      break;
    default:
      result = { type: "L", to: point(0) };
  }

  state.at = result.to;

  state.cubic = cubic;

  state.quadratic = quadratic;

  return result;
}

export function toAbsolute(segments: Segment[]): Absolute[] {
  const state = begin();

  return segments.map((source) => {
    const was = read(source, state);

    return { ...was, source, was };
  });
}

function same(a: Geometry, b: Geometry): boolean {
  if (a.type !== b.type) {
    return false;
  }

  if (a.type === "Z") {
    return true;
  }

  if (!near(a.to, b.to)) {
    return false;
  }

  if (a.type === "C" && b.type === "C") {
    return near(a.c1, b.c1) && near(a.c2, b.c2);
  }

  if (a.type === "A" && b.type === "A") {
    return (Object.keys(a.arc) as (keyof Arc)[]).every((key) => a.arc[key] === b.arc[key]);
  }

  return true;
}

/**
 * Commands able to express the geometry, from the one closest to the original to the most general one.
 * Points moved by the user are rounded one by one, so a mirrored handle can be off by a few rounding steps.
 */
function candidates(wanted: Absolute, state: State, decimals: number): string[] {
  const original = wanted.source?.letter.toUpperCase() || "";

  if (wanted.type === "C") {
    const curve = ["C"];

    const edited = wanted.was?.type !== "C" || !near(wanted.was.c1, wanted.c1);

    const tolerance = edited ? 4 * 10 ** -decimals : EPSILON;

    if (original === "S" && near(wanted.c1, state.cubic ? mirror(state.cubic, state.at) : state.at, tolerance)) {
      curve.unshift("S");
    }

    if (original === "Q" || original === "T") {
      // a cubic curve is a quadratic one only when both of its control points lead to the same q
      const q = lerp(state.at, wanted.c1, 3 / 2);

      if (near(q, lerp(wanted.to, wanted.c2, 3 / 2), tolerance)) {
        curve.unshift("Q");

        if (original === "T" && near(q, state.quadratic ? mirror(state.quadratic, state.at) : state.at, tolerance)) {
          curve.unshift("T");
        }
      }
    }

    return curve;
  }

  if (wanted.type === "L") {
    // the beginning is already rounded: half of a step is still the same height
    const moved = !wanted.was || !near(wanted.was.to, wanted.to);

    const tolerance = moved ? 0.51 * 10 ** -decimals : EPSILON;

    if (original === "H" && Math.abs(wanted.to.y - state.at.y) <= tolerance) {
      return ["H", "L"];
    }

    if (original === "V" && Math.abs(wanted.to.x - state.at.x) <= tolerance) {
      return ["V", "L"];
    }
  }

  return [wanted.type];
}

/** Points of a command in the order of its arguments, each with the value it had before the edit */
function pointsOf(type: string, wanted: Absolute, at: Point): [Point, Point | undefined][] {
  const was = wanted.was;

  const to: [Point, Point | undefined] = [wanted.to, was?.to];

  if (wanted.type === "C") {
    const before = was?.type === "C" ? was : undefined;

    const c2: [Point, Point | undefined] = [wanted.c2, before?.c2];

    if (type === "T") {
      return [to];
    }

    if (type === "Q") {
      const q = lerp(at, wanted.c1, 3 / 2);

      // the shape did not change, only the way of writing it: rounding here would spread to every following T
      const stays = before && near(before.c1, wanted.c1) && near(before.c2, wanted.c2);

      return [[q, stays ? q : undefined], to];
    }

    return type === "S" ? [c2, to] : [[wanted.c1, before?.c1], c2, to];
  }

  return [to];
}

function describe(from: string, to: string, moved: boolean): string {
  if (from === "") {
    return `new ${to}`;
  }

  if (from.toUpperCase() !== to.toUpperCase()) {
    return `${from} → ${to}`;
  }

  return moved ? `kept ${to}` : `compensated ${to}`;
}

/**
 * decimals: how many digits numbers changed by the user get (precisionFor() of geometry.lib.ts).
 * Points which have to stay where they were are written exactly.
 */
export function writePath(wanted: Absolute[], decimals: number): WrittenPath {
  const state = begin();

  const pieces: { text: string; letter: string; rule: string | null }[] = [];

  wanted.forEach((target, index) => {
    const { source } = target;

    if (source) {
      const probe = { ...state };

      if (same(read(source, probe), target)) {
        const previous = pieces.at(-1)?.letter;

        const inherited = previous === "M" ? "L" : previous === "m" ? "l" : previous;

        const needsLetter = source.implicit && inherited !== source.letter;

        pieces.push({
          text: needsLetter ? source.letter + source.text : source.text,
          letter: source.letter,
          rule: null,
        });

        Object.assign(state, probe);

        return;
      }
    }

    const flavour = source?.letter || pieces.at(-1)?.letter || "M";

    // the very first command is always relative to 0,0
    const relative = flavour !== flavour.toUpperCase();

    const type = candidates(target, state, decimals)[0];

    const letter = relative ? type.toLowerCase() : type;

    const origin = relative ? state.at : { x: 0, y: 0 };

    const values: string[] = [];

    if (target.type === "A") {
      const { rx, ry, rotation, large, sweep } = target.arc;

      const before = target.was?.type === "A" ? target.was.arc : null;

      values.push(
        formatNumber(rx, before?.rx === rx ? EXACT : decimals),
        formatNumber(ry, before?.ry === ry ? EXACT : decimals),
        formatNumber(rotation, before?.rotation === rotation ? EXACT : decimals),
        large ? "1" : "0",
        sweep ? "1" : "0",
      );
    }

    if (type !== "Z") {
      for (const [p, before] of pointsOf(type, target, state.at)) {
        for (const axis of ["x", "y"] as const) {
          const stays = before !== undefined && Math.abs(p[axis] - before[axis]) <= EPSILON;

          if ((type !== "V" || axis === "y") && (type !== "H" || axis === "x")) {
            values.push(formatNumber(p[axis] - origin[axis], stays ? EXACT : decimals));
          }
        }
      }
    }

    const moved = !target.was || !near(target.was.to, target.to);

    const text =
      (index === 0 ? source?.text.match(/^\s*/)?.[0] || "" : "") +
      letter +
      values.join(" ") +
      (source ? source.text.match(/[\s,]*$/)?.[0] : /\s$/.test(pieces.at(-1)?.text || "") ? " " : "");

    // s which follows its neighbour: the geometry is new, the text is not
    const rule = text === source?.text ? null : describe(source?.letter || "", letter, moved);

    pieces.push({ text, letter, rule });

    // the pen is where rounded numbers have put it, following segments have to start from there
    read({ letter, args: values.map(Number) }, state);
  });

  let d = "";

  const changes: WrittenPath["changes"] = [];

  pieces.forEach(({ text, rule }, index) => {
    const startsWithLetter = /^\s*[a-zA-Z]/.test(text);

    if (startsWithLetter) {
      // comma is allowed between numbers, not before a command
      d = d.replace(/[\s,]*,[\s,]*$/, " ");
    } else if (/[\d.]$/.test(d) && /^[\d.]/.test(text)) {
      d += " ";
    }

    const start = d.length;

    d += text;

    if (rule !== null) {
      changes.push({ index, start, end: start + text.trimEnd().length, rule });
    }
  });

  return { d: d.replace(/,\s*$/, ""), changes };
}

/** The naive way, for comparison and for tests: everything in absolute M L C Z */
export function writeNormalised(wanted: Absolute[], decimals: number): string {
  let at: Point = { x: 0, y: 0 };

  const text = (...points: Point[]): string =>
    points.map((p) => `${formatNumber(p.x, decimals)} ${formatNumber(p.y, decimals)}`).join(" ");

  return wanted
    .map((segment) => {
      const from = at;

      at = segment.to;

      if (segment.type === "Z") {
        return "Z";
      }

      return segment.type === "M" || segment.type === "L"
        ? `${segment.type}${text(segment.to)}`
        : curvesOf(segment, from)
            .map(([, c1, c2, to]) => `C${text(c1, c2, to)}`)
            .join(" ");
    })
    .join(" ");
}

/** Curves drawn by a segment, for drawing, boxes and finding the nearest point. M draws nothing */
export function curvesOf(segment: Absolute, from: Point): Cubic[] {
  if (segment.type === "M") {
    return [];
  }

  if (segment.type === "C") {
    return [[from, segment.c1, segment.c2, segment.to]];
  }

  if (segment.type === "A") {
    const { rx, ry, rotation, large, sweep } = segment.arc;

    return arcToCubics(from, { x: rx, y: ry }, rotation, large, sweep, segment.to);
  }

  return [[from, lerp(from, segment.to, 1 / 3), lerp(from, segment.to, 2 / 3), segment.to]];
}

/** Arc as segments with curves, one-way */
export function arcToCubicSegments(segment: Absolute, from: Point): Absolute[] {
  return curvesOf(segment, from).map(([, c1, c2, to]) => ({ type: "C", c1, c2, to }));
}
