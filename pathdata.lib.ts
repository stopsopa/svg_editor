/**
 * Path data: parsing and writing of the "d" attribute which keeps every segment AS WRITTEN and, on an edit,
 * rewrites only the segments the edit touched (PLAN.md section 4.2).
 *
 * The problem: svg can spell the same shape in many ways (relative or absolute, h / v / s / t shortcuts, arcs,
 * commands repeated without a letter). The easy way to build an editor is to convert every path to one simple
 * form (absolute M L C Z) and write that back. Then moving one point rewrites the whole attribute, turns true
 * arcs into approximations and loses the meaning of shortcuts ("this line is horizontal").
 *
 * What this lib does instead - two views of one path:
 *   source segments : each segment as written (letter, number tokens, the exact text) - used for writing
 *   absolute view   : derived, every segment with absolute points (H/V as L, S as C, T as Q) - used for
 *                     drawing, hit testing and for describing an edit
 *
 * An edit is described as the DESIRED absolute geometry of every segment. encode() then walks the path and for
 * each source segment asks one question: "does your original text, read in the new context, still give
 * the desired geometry?". Yes -> the text is kept character for character. No -> only that segment is rewritten,
 * in its own command type when that type can express the geometry, otherwise upgraded (H/V -> L, S -> C, T -> Q).
 * All edit rules of the plan fall out of that single question:
 *   locality            - a segment whose reading did not change is never touched
 *   chain compensation  - a relative segment after a moved point reads differently -> rewritten to end where it did
 *   keep type           - "h" stays "h" after a horizontal move, relative stays relative
 *   fallback upgrade    - "v" which would have to move sideways becomes "l"
 *   S / T dependants    - their borrowed handle changed -> expanded to C / Q so the shape stays
 *   arcs                - stay arcs, only their end point numbers change
 *   Z                   - never replaced; a relative command after it is compensated like any other
 *
 * Pure lib, no DOM: tested in node (pathdata.lib.test.ts), also with thousands of random paths and edits.
 *
 * Usage:
 *
 *   const path = parsePath("M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z");
 *   const desired = toDesired(path);            // absolute geometry of every segment, linked to its source
 *   desired[1].to = { x: 95, y: 10 };           // move the end of "h80" 5 units right
 *   const result = encode(path, desired, { decimals: 2 });
 *   serializePath(result.path);                 // "M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 H10 z"
 *   result.changes;                             // which segments were rewritten and by which rule
 */
import { formatNumber } from "./geometry.lib.ts";
import type { Point } from "./geometry.lib.ts";

// number of arguments of each command
const ARGUMENTS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

const EPSILON = 1e-7;

// the most decimals this lib ever writes
const MAX_DECIMALS = 10;

export type Segment = {
  // separators (whitespace, commas) standing before this segment in the source
  lead: string;
  // command letter as written, or the letter this segment repeats when it is written without one
  command: string;
  // written without its letter (repeats the previous command)
  implicit: boolean;
  // number tokens exactly as written
  args: string[];
  // exact source text of the segment, without lead: letter (unless implicit) and arguments with their separators
  text: string;
};

export type PathData = { segments: Segment[]; trailing: string };

export type AbsM = { type: "M"; to: Point };

export type AbsL = { type: "L"; to: Point };

export type AbsC = { type: "C"; c1: Point; c2: Point; to: Point };

export type AbsQ = { type: "Q"; c: Point; to: Point };

export type AbsA = { type: "A"; rx: number; ry: number; rotation: number; large: boolean; sweep: boolean; to: Point };

export type AbsZ = { type: "Z"; to: Point };

/**
 * Absolute geometry of one segment. "from" is where it starts (end of the previous one).
 */
export type Abs = (AbsM | AbsL | AbsC | AbsQ | AbsA | AbsZ) & { from: Point };

/**
 * Desired geometry of one segment after an edit.
 * source   : index of the source segment it comes from (its text is kept when it still fits), null for a new one
 * relative : for a new segment, whether to write it with a relative command
 */
export type Desired = (AbsM | AbsL | AbsC | AbsQ | AbsA | AbsZ) & { source: number | null; relative?: boolean };

export type ChangeRule = "kept type" | "upgraded" | "expanded" | "compensated" | "inserted" | "removed" | "made explicit" | "separator";

export type Change = {
  // index in the new path (for "removed": index in the old path)
  index: number;
  rule: ChangeRule;
  before: string;
  after: string;
  // plain words for the rule log of the case study
  detail: string;
};

type Context = {
  current: Point;
  // start of the current subpath (where Z returns)
  start: Point;
  // last control point of the previous segment when it was a cubic / quadratic (what S / T reflect)
  cubic: Point | null;
  quadratic: Point | null;
};

function initialContext(): Context {
  return { current: { x: 0, y: 0 }, start: { x: 0, y: 0 }, cubic: null, quadratic: null };
}

function isRelative(command: string): boolean {
  return command === command.toLowerCase();
}

function isSeparator(char: string): boolean {
  return char === " " || char === "\t" || char === "\n" || char === "\r" || char === "\f" || char === ",";
}

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

/**
 * Parses the "d" attribute keeping the exact text of every segment.
 * serializePath(parsePath(d)) === d for every valid d. Throws Error with the position of the problem.
 */
export function parsePath(d: string): PathData {
  const segments: Segment[] = [];

  let index = 0;

  let last: string | null = null;

  let trailing = "";

  while (true) {
    const leadStart = index;

    while (index < d.length && isSeparator(d[index])) {
      index += 1;
    }

    const lead = d.slice(leadStart, index);

    if (index >= d.length) {
      trailing = lead;

      break;
    }

    const textStart = index;

    const char = d[index];

    let command: string;

    let implicit = false;

    if (char.toLowerCase() in ARGUMENTS && /[a-zA-Z]/.test(char)) {
      command = char;

      index += 1;
    } else if (last !== null && last.toLowerCase() !== "z" && /[0-9.+-]/.test(char)) {
      implicit = true;

      // a moveto repeated without a letter means lineto
      command = last === "M" ? "L" : last === "m" ? "l" : last;
    } else {
      throw new Error(`pathdata: unexpected >${char}< at position ${index} of >${d}<`);
    }

    if (segments.length === 0 && command.toLowerCase() !== "m") {
      throw new Error(`pathdata: path has to start with M or m, found >${command}< in >${d}<`);
    }

    const count = ARGUMENTS[command.toLowerCase()];

    const args: string[] = [];

    for (let position = 0; position < count; position += 1) {
      while (index < d.length && isSeparator(d[index])) {
        index += 1;
      }

      // flags of an arc are single characters and may be written without separators: "a1 1 0 01 5 5"
      if (command.toLowerCase() === "a" && (position === 3 || position === 4)) {
        if (d[index] !== "0" && d[index] !== "1") {
          throw new Error(`pathdata: expected arc flag 0 or 1 at position ${index} of >${d}<`);
        }

        args.push(d[index]);

        index += 1;
      } else {
        NUMBER.lastIndex = index;

        const match = NUMBER.exec(d);

        if (match === null) {
          throw new Error(`pathdata: expected a number at position ${index} of >${d}<`);
        }

        args.push(match[0]);

        index += match[0].length;
      }
    }

    segments.push({ lead, command, implicit, args, text: d.slice(textStart, index) });

    last = command;
  }

  return { segments, trailing };
}

export function serializePath(path: PathData): string {
  return path.segments.map((segment) => segment.lead + segment.text).join("") + path.trailing;
}

function reflect(point: Point, around: Point): Point {
  return { x: 2 * around.x - point.x, y: 2 * around.y - point.y };
}

/**
 * Reads one source segment in given context: its absolute geometry and the context after it.
 */
function interpret(segment: Segment, context: Context): { abs: Abs; context: Context } {
  const relative = isRelative(segment.command);

  const numbers = segment.args.map(Number);

  const { current } = context;

  const ox = relative ? current.x : 0;

  const oy = relative ? current.y : 0;

  const from = { ...current };

  switch (segment.command.toLowerCase()) {
    case "m": {
      const to = { x: ox + numbers[0], y: oy + numbers[1] };

      return { abs: { type: "M", from, to }, context: { current: to, start: to, cubic: null, quadratic: null } };
    }

    case "l": {
      const to = { x: ox + numbers[0], y: oy + numbers[1] };

      return { abs: { type: "L", from, to }, context: { ...context, current: to, cubic: null, quadratic: null } };
    }

    case "h": {
      const to = { x: ox + numbers[0], y: current.y };

      return { abs: { type: "L", from, to }, context: { ...context, current: to, cubic: null, quadratic: null } };
    }

    case "v": {
      const to = { x: current.x, y: oy + numbers[0] };

      return { abs: { type: "L", from, to }, context: { ...context, current: to, cubic: null, quadratic: null } };
    }

    case "c": {
      const c1 = { x: ox + numbers[0], y: oy + numbers[1] };

      const c2 = { x: ox + numbers[2], y: oy + numbers[3] };

      const to = { x: ox + numbers[4], y: oy + numbers[5] };

      return { abs: { type: "C", from, c1, c2, to }, context: { ...context, current: to, cubic: c2, quadratic: null } };
    }

    case "s": {
      const c1 = context.cubic === null ? { ...current } : reflect(context.cubic, current);

      const c2 = { x: ox + numbers[0], y: oy + numbers[1] };

      const to = { x: ox + numbers[2], y: oy + numbers[3] };

      return { abs: { type: "C", from, c1, c2, to }, context: { ...context, current: to, cubic: c2, quadratic: null } };
    }

    case "q": {
      const c = { x: ox + numbers[0], y: oy + numbers[1] };

      const to = { x: ox + numbers[2], y: oy + numbers[3] };

      return { abs: { type: "Q", from, c, to }, context: { ...context, current: to, cubic: null, quadratic: c } };
    }

    case "t": {
      const c = context.quadratic === null ? { ...current } : reflect(context.quadratic, current);

      const to = { x: ox + numbers[0], y: oy + numbers[1] };

      return { abs: { type: "Q", from, c, to }, context: { ...context, current: to, cubic: null, quadratic: c } };
    }

    case "a": {
      const to = { x: ox + numbers[5], y: oy + numbers[6] };

      return {
        abs: { type: "A", from, rx: numbers[0], ry: numbers[1], rotation: numbers[2], large: numbers[3] === 1, sweep: numbers[4] === 1, to },
        context: { ...context, current: to, cubic: null, quadratic: null },
      };
    }

    default: {
      const to = { ...context.start };

      return { abs: { type: "Z", from, to }, context: { ...context, current: to, cubic: null, quadratic: null } };
    }
  }
}

/**
 * Absolute geometry of every segment, one entry per source segment, in order.
 */
export function toAbsolute(path: PathData): Abs[] {
  let context = initialContext();

  return path.segments.map((segment) => {
    const result = interpret(segment, context);

    context = result.context;

    return result.abs;
  });
}

/**
 * The starting point of describing an edit: desired geometry equal to the current one, every entry linked
 * to its source segment. Change the points you want to move and give the list to encode().
 */
export function toDesired(path: PathData): Desired[] {
  return toAbsolute(path).map((abs, index) => {
    const { from: _from, ...rest } = abs;

    return { ...structuredClone(rest), source: index } as Desired;
  });
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPSILON;
}

function nearPoint(a: Point, b: Point): boolean {
  return near(a.x, b.x) && near(a.y, b.y);
}

/**
 * Do the two describe the same segment? Start points are not compared: they follow from the previous segment.
 */
function sameGeometry(a: AbsM | AbsL | AbsC | AbsQ | AbsA | AbsZ, b: AbsM | AbsL | AbsC | AbsQ | AbsA | AbsZ): boolean {
  if (a.type !== b.type) {
    return false;
  }

  if (a.type === "Z") {
    return true;
  }

  if (!nearPoint(a.to, b.to)) {
    return false;
  }

  if (a.type === "C" && b.type === "C") {
    return nearPoint(a.c1, b.c1) && nearPoint(a.c2, b.c2);
  }

  if (a.type === "Q" && b.type === "Q") {
    return nearPoint(a.c, b.c);
  }

  if (a.type === "A" && b.type === "A") {
    return near(a.rx, b.rx) && near(a.ry, b.ry) && near(a.rotation, b.rotation) && a.large === b.large && a.sweep === b.sweep;
  }

  return true;
}

/**
 * May a segment with given letter be written without its letter right after a segment with previous letter?
 */
function mayBeImplicit(previous: string | null, command: string): boolean {
  if (previous === null) {
    return false;
  }

  if (previous === "M") {
    return command === "L";
  }

  if (previous === "m") {
    return command === "l";
  }

  return previous === command && command.toLowerCase() !== "z";
}

function decimalsOf(token: string): number {
  if (/[eE]/.test(token)) {
    return MAX_DECIMALS;
  }

  const dot = token.indexOf(".");

  return dot === -1 ? 0 : token.length - dot - 1;
}

/**
 * Writes a segment for desired geometry, in the command type of its source when that type can express it.
 */
function write(desired: Desired, context: Context, source: Segment | null, previous: string | null, decimals: number): Segment {
  const relative = source === null ? desired.relative === true : isRelative(source.command);

  const sourceType = source === null ? "" : source.command.toLowerCase();

  const { current } = context;

  const ox = relative ? current.x : 0;

  const oy = relative ? current.y : 0;

  const fx = (value: number): string => formatNumber(value - ox, decimals);

  const fy = (value: number): string => formatNumber(value - oy, decimals);

  const pair = (point: Point): string[] => [fx(point.x), fy(point.y)];

  let type: string;

  let args: string[];

  switch (desired.type) {
    case "M":
      type = "m";

      args = pair(desired.to);

      break;

    case "L":
      if (sourceType === "h" && near(desired.to.y, current.y)) {
        type = "h";

        args = [fx(desired.to.x)];
      } else if (sourceType === "v" && near(desired.to.x, current.x)) {
        type = "v";

        args = [fy(desired.to.y)];
      } else {
        type = "l";

        args = pair(desired.to);
      }

      break;

    case "C": {
      const reflected = context.cubic === null ? current : reflect(context.cubic, current);

      if (sourceType === "s" && nearPoint(desired.c1, reflected)) {
        type = "s";

        args = [...pair(desired.c2), ...pair(desired.to)];
      } else {
        type = "c";

        args = [...pair(desired.c1), ...pair(desired.c2), ...pair(desired.to)];
      }

      break;
    }

    case "Q": {
      const reflected = context.quadratic === null ? current : reflect(context.quadratic, current);

      if (sourceType === "t" && nearPoint(desired.c, reflected)) {
        type = "t";

        args = pair(desired.to);
      } else {
        type = "q";

        args = [...pair(desired.c), ...pair(desired.to)];
      }

      break;
    }

    case "A":
      type = "a";

      args = [
        formatNumber(desired.rx, decimals),
        formatNumber(desired.ry, decimals),
        formatNumber(desired.rotation, decimals),
        desired.large ? "1" : "0",
        desired.sweep ? "1" : "0",
        ...pair(desired.to),
      ];

      break;

    default:
      type = "z";

      args = [];
  }

  let command = relative ? type : type.toUpperCase();

  if (type === "z" && source !== null) {
    // z and Z mean the same: keep the one which was written
    command = source.command;
  }

  const implicit = source !== null && source.implicit && source.command === command && mayBeImplicit(previous, command);

  let lead = source === null ? "" : source.lead;

  if (implicit && lead === "") {
    // nothing may glue the first number to the previous token
    lead = " ";
  }

  return { lead, command, implicit, args, text: (implicit ? "" : command) + args.join(" ") };
}

function describe(source: Segment | null, written: Segment, geometryChanged: boolean): { rule: ChangeRule; detail: string } {
  if (source === null) {
    return { rule: "inserted", detail: `inserted ${written.command}` };
  }

  const before = source.command.toLowerCase();

  const after = written.command.toLowerCase();

  if (before !== after) {
    if (before === "s" || before === "t") {
      return { rule: "expanded", detail: `expanded ${source.command} → ${written.command}: the handle it borrowed from the previous segment changed` };
    }

    return { rule: "upgraded", detail: `upgraded ${source.command} → ${written.command}: ${source.command} cannot express the new position` };
  }

  if (source.implicit && !written.implicit) {
    return { rule: "made explicit", detail: `wrote the letter ${written.command}: the command before it is no longer the same` };
  }

  if (geometryChanged) {
    return { rule: "kept type", detail: `kept ${written.command}, new numbers` };
  }

  return { rule: "compensated", detail: `compensated ${written.command}: it starts from a moved point and still has to end where it did` };
}

/**
 * Rewrites the path so that it has the desired geometry, changing as little of its text as possible.
 *
 * desired  : one entry per segment of the result, in order. Entries linked to a source segment keep its text
 *            when it still gives the desired geometry. Source segments not referenced are removed.
 * decimals : how many decimals new numbers may have. Desired coordinates are expected to be already rounded
 *            to it (the caller knows the precision, see coords.lib.ts). Numbers which need more to stay exact
 *            (differences against existing tokens with more decimals) get more, never more than 10.
 */
export function encode(path: PathData, desired: Desired[], options: { decimals: number }): { path: PathData; changes: Change[] } {
  if (desired.length > 0 && desired[0].type !== "M") {
    throw new Error("pathdata: the first segment has to be M");
  }

  const original = toAbsolute(path);

  let precision = options.decimals;

  for (const segment of path.segments) {
    for (const token of segment.args) {
      precision = Math.max(precision, decimalsOf(token));
    }
  }

  precision = Math.min(MAX_DECIMALS, precision);

  // a new segment is separated from the previous one the way the path separates its segments
  const spaced = path.segments.some((segment, index) => index > 0 && segment.lead !== "");

  const segments: Segment[] = [];

  const changes: Change[] = [];

  const used = new Set<number>();

  let context = initialContext();

  let previous: string | null = null;

  let previousRewritten = false;

  for (const [index, wanted] of desired.entries()) {
    const source = wanted.source === null ? null : path.segments[wanted.source];

    if (wanted.source !== null) {
      if (source === undefined || used.has(wanted.source)) {
        throw new Error(`pathdata: wrong or repeated source >${wanted.source}< of desired segment ${index}`);
      }

      used.add(wanted.source);
    }

    let segment: Segment | null = null;

    if (source !== null && source !== undefined) {
      const fits = sameGeometry(interpret(source, context).abs, wanted) && (!source.implicit || mayBeImplicit(previous, source.command));

      if (fits) {
        segment = { ...source, args: [...source.args] };

        if (previousRewritten && segment.lead === "" && /^[0-9.+-]/.test(segment.text)) {
          // the previous segment got new numbers: keep them from gluing to this one
          segment.lead = " ";

          changes.push({ index, rule: "separator", before: source.lead + source.text, after: segment.lead + segment.text, detail: "added a space before it" });
        }
      }
    }

    if (segment === null) {
      segment = write(wanted, context, source === undefined ? null : source, previous, precision);

      if (wanted.source === null && spaced && index > 0) {
        segment.lead = " ";
      }

      const geometryChanged = wanted.source === null || !sameGeometry(original[wanted.source], wanted);

      const description = describe(source === undefined ? null : source, segment, geometryChanged);

      changes.push({
        index,
        rule: description.rule,
        before: source === null || source === undefined ? "" : source.lead + source.text,
        after: segment.lead + segment.text,
        detail: description.detail,
      });

      previousRewritten = true;
    } else {
      previousRewritten = false;
    }

    segments.push(segment);

    // the model is what was written: continue from the numbers of the text, not from the wish
    context = interpret(segment, context).context;

    previous = segment.command;
  }

  for (const [index, segment] of path.segments.entries()) {
    if (!used.has(index)) {
      changes.push({ index, rule: "removed", before: segment.lead + segment.text, after: "", detail: `removed ${segment.command}` });
    }
  }

  return { path: { segments, trailing: path.trailing }, changes };
}

/**
 * The naive alternative this lib exists to avoid: rewrites the whole path to absolute M L C Z.
 * Quadratic curves are raised to cubic (exact). Arcs are kept as A here: turning them into curves
 * is an approximation, done only on request by the bezier / pathops modules.
 * Used by the case study to show the difference side by side.
 */
export function normalizeAll(path: PathData, options: { decimals: number }): PathData {
  const f = (value: number): string => formatNumber(value, options.decimals);

  const segments: Segment[] = toAbsolute(path).map((abs, index) => {
    let command: string;

    let args: string[];

    if (abs.type === "M" || abs.type === "L") {
      command = abs.type;

      args = [f(abs.to.x), f(abs.to.y)];
    } else if (abs.type === "C") {
      command = "C";

      args = [f(abs.c1.x), f(abs.c1.y), f(abs.c2.x), f(abs.c2.y), f(abs.to.x), f(abs.to.y)];
    } else if (abs.type === "Q") {
      const [c1, c2] = quadraticToCubic(abs.from, abs.c, abs.to);

      command = "C";

      args = [f(c1.x), f(c1.y), f(c2.x), f(c2.y), f(abs.to.x), f(abs.to.y)];
    } else if (abs.type === "A") {
      command = "A";

      args = [f(abs.rx), f(abs.ry), f(abs.rotation), abs.large ? "1" : "0", abs.sweep ? "1" : "0", f(abs.to.x), f(abs.to.y)];
    } else {
      command = "Z";

      args = [];
    }

    return { lead: index === 0 ? "" : " ", command, implicit: false, args, text: command + args.join(" ") };
  });

  return { segments, trailing: "" };
}

/**
 * Control points of the cubic drawing exactly the same curve as given quadratic.
 */
export function quadraticToCubic(from: Point, control: Point, to: Point): [Point, Point] {
  return [
    { x: from.x + (2 / 3) * (control.x - from.x), y: from.y + (2 / 3) * (control.y - from.y) },
    { x: to.x + (2 / 3) * (control.x - to.x), y: to.y + (2 / 3) * (control.y - to.y) },
  ];
}
