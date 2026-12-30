/**
 * Operations on whole shapes as actions of the editor: pathops.lib.ts, intersect.lib.ts, boolean.lib.ts and
 * clipmask.lib.ts connected with selected elements, and the small panel with their numbers.
 */
import { selectField } from "./common.ts";
import type { Action } from "./actions.lib.ts";
import { closeSubpath, fromAbsolute, openSubpath, reverse, toAbsoluteSegments, type BezierPath } from "./bezier.lib.ts";
import { numberField, type NumberField } from "./numbers.ts";
import { combine, offsetArea, type Corners, type Operation, type Paper } from "./boolean.lib.ts";
import { coverOf, coverWith, releaseCover, type CoverKind } from "./clipmask.lib.ts";
import type { Config } from "./config.ts";
import { screenMatrix } from "./coords.lib.ts";
import type { Editor } from "./editor.core.ts";
import { formatNumber, invert, multiply, precisionFor, unitsPerPx, type Matrix } from "./geometry.lib.ts";
import { addPointsAt, crossPaths } from "./intersect.lib.ts";
import { parsePath, toAbsolute, writePath } from "./pathdata.lib.ts";
import { extendSubpath, flattenPath, joinSubpaths, simplifyPath, splitAt, trimSubpath } from "./pathops.lib.ts";
import { isPrimitive, toPathData } from "./shapes.lib.ts";
import { replaceWithPath, transformSegments } from "./transform.lib.ts";

/** paper.js is loaded with a classic script, see thirdparty.json */
export const getPaper = (): Paper => (globalThis as unknown as { paper: Paper }).paper;

const isShape = (element: Element): boolean => element.localName === "path" || isPrimitive(element.localName);

export const dOf = (element: Element): string =>
  element.localName === "path"
    ? element.getAttribute("d") || ""
    : isPrimitive(element.localName)
      ? toPathData(element.localName, Object.fromEntries([...element.attributes].map((a) => [a.name, a.value]))) || ""
      : "";

/** d of an element in coordinates of another one */
export function dIn(element: SVGGraphicsElement, target: SVGGraphicsElement): string {
  if (element === target) {
    return dOf(element);
  }

  const [from, to] = [screenMatrix(element), screenMatrix(target)];

  const back = to && invert(to);

  if (!from || !back) {
    return "";
  }

  return writePath(transformSegments(toAbsolute(parsePath(dOf(element))), multiply(back, from) as Matrix), 5).d;
}

const evenodd = (element: Element): boolean => getComputedStyle(element).fillRule === "evenodd";

/** Result takes the look of the lowest shape, others disappear. "" removes all of them */
export function combineElements(
  paper: Paper,
  operation: Operation,
  elements: SVGGraphicsElement[],
): SVGGraphicsElement | null {
  const [first, ...rest] = elements;

  const d = combine(
    paper,
    operation,
    elements.map((e) => ({ d: dIn(e, first), evenodd: evenodd(e) })),
  );

  rest.forEach((e) => e.remove());

  if (d === "") {
    first.remove();

    return null;
  }

  const path = first.localName === "path" ? first : (replaceWithPath(first) as SVGGraphicsElement);

  path.setAttribute("d", d);

  // holes are written by the direction of drawing
  if (evenodd(path)) {
    path.removeAttribute("fill-rule");

    path.style.removeProperty("fill-rule");
  }

  return path;
}

type Settings = { tolerance: number; distance: number; from: number; to: number };

export function mountPathOperations(
  host: HTMLElement,
  editor: Editor,
  config: Config,
): { ids: string[]; render: () => void } {
  const { selection, actions, viewport, doc } = editor;

  const frame = (): number => Math.min(viewport.frame().rect.width, viewport.frame().rect.height);

  const round = (value: number): number => Number(formatNumber(value, 3));

  const settings: Settings = { tolerance: 0, distance: 0, from: 0, to: 100 };

  let corners: Corners = config.pathops.corners === "sharp" ? "sharp" : "round";

  /** the user has written own numbers, another size of the document should not change them */
  let touched = false;

  const shapes = (): SVGGraphicsElement[] => selection.elements().filter(isShape);

  const paths = (): SVGPathElement[] =>
    selection.elements().filter((e) => e.localName === "path") as unknown as SVGPathElement[];

  const load = (path: Element): BezierPath => fromAbsolute(toAbsolute(parsePath(dOf(path))), config.nodeType);

  function save(path: SVGPathElement, result: BezierPath): void {
    const matrix = screenMatrix(path);

    path.setAttribute(
      "d",
      writePath(toAbsoluteSegments(result), precisionFor(matrix ? unitsPerPx(matrix) : 1, config.precision)).d,
    );
  }

  const some = (count: number, list: () => Element[], what: string) => (): string | null =>
    list().length >= count ? null : `select ${count === 1 ? what : `at least ${count} ${what}s`}`;

  /** the same operation on every subpath of every selected path */
  const each = (change: (path: BezierPath, sub: number) => BezierPath) => (): void =>
    paths().forEach((path) => {
      const before = load(path);

      save(
        path,
        before.reduce((all, _, sub) => change(all, sub), before),
      );
    });

  const boolean = (id: Operation, label: string, explains: string, loses: string): Action => ({
    id,
    label,
    explains,
    loses,
    disabled: some(2, shapes, "shape"),
    run: () => {
      const result = combineElements(getPaper(), id, shapes());

      selection.set(result ? [result] : []);
    },
  });

  const cover = (id: string, label: string, kind: CoverKind, explains: string): Action => ({
    id,
    label,
    explains,
    disabled: some(2, selection.elements, "element"),
    run: () => {
      const all = selection.elements();

      const top = all[all.length - 1];

      const rest = all.slice(0, -1);

      coverWith(doc.root(), top, rest, kind);

      selection.set(rest);
    },
  });

  const list: Action[] = [
    boolean("unite", "Union", "Joins shapes into one.", "Shapes became one, they can't be moved separately."),
    boolean(
      "subtract",
      "Difference",
      "Cuts upper shapes out of the lowest one.",
      "Upper shapes were cut out of the lowest one and are gone.",
    ),
    boolean("intersect", "Intersection", "Leaves the part common for all shapes.", "Only the common part is left."),
    boolean(
      "exclude",
      "Exclusion",
      "Leaves everything without the common part.",
      "Shapes became one without the common part.",
    ),
    {
      id: "offset",
      label: "Offset",
      explains: "Moves the outline out by the distance, or in when it is negative.",
      loses: "The original outline is replaced with the parallel one.",
      disabled: () => some(1, shapes, "a shape")() || (settings.distance === 0 ? "distance is 0" : null),
      run: () => {
        const result = shapes().map((element) => {
          // a line without filling has no inside, the result is the area around it
          const open = getComputedStyle(element).fill === "none" && load(element).some((s) => !s.closed);

          const area = { d: dOf(element), evenodd: evenodd(element) };

          const raw = offsetArea(getPaper(), area, settings.distance, settings.tolerance / 6, open, corners);

          const path = element.localName === "path" ? element : replaceWithPath(element as unknown as SVGElement);

          if (!path || raw === "") {
            path?.remove();

            return null;
          }

          path.setAttribute("d", raw);

          // circles moved along the line leave many points
          save(path as unknown as SVGPathElement, simplifyPath(load(path), settings.tolerance));

          return path;
        });

        selection.set(result.filter((e) => e !== null));
      },
    },
    {
      id: "simplify",
      label: "Simplify",
      explains: "Removes points which are not needed, within the tolerance.",
      loses: "Points which were not needed are gone, the shape could move by the tolerance.",
      disabled: some(1, paths, "a path"),
      run: () => paths().forEach((path) => save(path, simplifyPath(load(path), settings.tolerance))),
    },
    {
      id: "flatten",
      label: "Flatten",
      explains: "Changes curves to short straight lines, within the tolerance.",
      loses: "Curves are many straight lines now.",
      disabled: some(1, paths, "a path"),
      run: () => paths().forEach((path) => save(path, flattenPath(load(path), settings.tolerance))),
    },
    {
      id: "trim",
      label: "Trim",
      explains: "Leaves only the part of the line between from % and to %.",
      loses: "The part outside of from - to is gone.",
      disabled: () =>
        some(1, paths, "a path")() ||
        (settings.from <= 0 && settings.to >= 100 ? "from 0 to 100% is everything" : null),
      run: each((path, sub) => trimSubpath(path, sub, settings.from / 100, settings.to / 100)),
    },
    {
      id: "extend",
      label: "Extend ends",
      explains: "Makes open lines longer by the distance, on both ends.",
      disabled: () =>
        some(1, paths, "a path")() ||
        (paths().some((p) => load(p).some((s) => !s.closed)) ? null : "all lines are closed"),
      run: each((path, sub) => extendSubpath(path, sub, Math.abs(settings.distance))),
    },
    {
      id: "reverse",
      label: "Reverse",
      explains: "Turns the direction of drawing: the beginning becomes the end.",
      disabled: some(1, paths, "a path"),
      run: each(reverse),
    },
    {
      id: "closePath",
      label: "Close / open",
      explains: "Joins the end with the beginning, or opens a closed path.",
      disabled: some(1, paths, "a path"),
      run: each((path, sub) => (path[sub].closed ? openSubpath(path, sub) : closeSubpath(path, sub))),
    },
    {
      id: "splitPath",
      label: "Split at points",
      explains: "Cuts the path at points selected with the node tool.",
      disabled: () => ((editor.bezier()?.selected().length || 0) > 0 ? null : "select points with the node tool"),
      run: () => {
        const bezier = editor.bezier();

        const [path] = paths();

        if (bezier && path) {
          // from the end, addresses of the earlier ones stay true
          const refs = [...bezier.selected()].sort((a, b) => b.sub - a.sub || b.index - a.index);

          save(path, refs.reduce(splitAt, bezier.path()));

          bezier.reload();
        }
      },
    },
    {
      id: "join",
      label: "Join ends",
      explains: "Connects open lines at their nearest ends.",
      disabled: () => {
        const open = paths().flatMap((p) => load(p).filter((s) => !s.closed)).length;

        return open >= 2 ? null : "two open lines are needed, in one path or in two";
      },
      run: () => {
        const [first, ...rest] = paths();

        const parts = [
          load(first),
          ...rest.map((p) => fromAbsolute(toAbsolute(parsePath(dIn(p, first))), config.nodeType)),
        ];

        let path = parts.flat();

        const open = path.map((s, i) => (s.closed ? -1 : i)).filter((i) => i !== -1);

        // every next one is joined to the first
        open.slice(1).forEach((sub, k) => (path = joinSubpaths(path, open[0], sub - k)));

        rest.forEach((p) => p.remove());

        save(first, path);

        selection.set([first]);
      },
    },
    {
      id: "crossings",
      label: "Points at crossings",
      explains: "Adds points where selected paths cross each other.",
      disabled: some(2, paths, "path"),
      run: () => {
        const all = paths();

        // written at the end, so every path is compared with the original ones
        const results = all.map((path) => {
          const own = load(path);

          const places = all
            .filter((other) => other !== path)
            .flatMap((other) => crossPaths(own, fromAbsolute(toAbsolute(parsePath(dIn(other, path))), config.nodeType)))
            .map((c) => c.one);

          return writePath(toAbsoluteSegments(addPointsAt(own, places)), 4).d;
        });

        all.forEach((path, i) => path.setAttribute("d", results[i]));
      },
    },
    cover("clip", "Clip with the top one", "clip-path", "Shows the others only inside of the top shape."),
    cover("mask", "Mask with the top one", "mask", "The top shape decides what is visible: white shows, black hides."),
    {
      id: "releaseCover",
      label: "Release clip / mask",
      explains: "Removes the clip or mask and shows its shape again.",
      loses: "The shape is a normal one again and the connection is gone.",
      disabled: () =>
        selection.elements().some((e) => coverOf(e, "clip-path") || coverOf(e, "mask"))
          ? null
          : "nothing selected has a clip or a mask",
      run: () => selection.set(selection.elements().flatMap((e) => [e, ...releaseCover(doc.root(), e)])),
    },
  ];

  actions.register(list);

  host.classList.add("paint-panel");

  function render(): void {
    if (!touched) {
      settings.tolerance = round(config.pathops.tolerance * frame());

      settings.distance = round(config.pathops.distance * frame());
    }

    const field = (name: keyof Settings, label: string, more: Partial<NumberField>): string =>
      numberField({ testid: `setting-${name}`, label, value: settings[name], data: { setting: name }, ...more });

    const percent = { range: 100, min: 0, max: 100 };

    host.hidden = shapes().length === 0;

    if (!host.contains(document.activeElement)) {
      host.innerHTML = `<fieldset><legend>numbers for operations</legend>
        <div class="paint-row">${field("distance", "offset, extend by", { range: frame() / 4 })}${field("tolerance", "tolerance", { range: frame() / 50, min: 0, positive: true })}</div>
        <div class="paint-row">${selectField({ testid: "setting-corners", label: "corners of offset", options: ["round", "sharp"], value: corners })}</div>
        <div class="paint-row">${field("from", "trim from %", percent)}${field("to", "to %", percent)}</div></fieldset>`;
    }
  }

  host.addEventListener("input", (event) => {
    if (event.target instanceof HTMLSelectElement) {
      corners = event.target.value as Corners;

      return;
    }

    const { dataset, valueAsNumber } = event.target as HTMLInputElement;

    if (dataset.setting && Number.isFinite(valueAsNumber)) {
      settings[dataset.setting as keyof Settings] = valueAsNumber;

      touched = touched || dataset.setting === "distance" || dataset.setting === "tolerance";

      settings.tolerance = Math.max(1e-6, settings.tolerance);
    }
  });

  render();

  return { ids: list.map((a) => a.id), render };
}
