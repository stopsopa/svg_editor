/**
 * Ready effects: shadow, glow, blur. A general editor of filters would be another program, so any filter which isn't
 * exactly one of these is "custom": visible, kept, never changed by the editor.
 *
 * Pure: a filter is described by plain data, filter.panel.ts turns it into elements.
 */
import { formatNumber, type Rect } from "./geometry.lib.ts";

export type Effect =
  | { preset: "shadow"; dx: number; dy: number; blur: number; color: string; opacity: number }
  | { preset: "glow"; blur: number; color: string; opacity: number }
  | { preset: "blur"; amount: number };

export type FilterNode = { name: string; attributes: Record<string, string>; children: FilterNode[] };

const n = (value: number): string => formatNumber(value, 3);

/**
 * Area in which the filter draws. By default it is only 10% bigger than the shape, so a far shadow would be cut, and
 * for a horizontal line, whose box has no height, nothing would be visible at all. That is why it is given in units.
 * outline: half of the thickness of the line, box doesn't contain it
 */
export function regionFor(effect: Effect, box: Rect, outline: number): Rect {
  // gaussian blur reaches visibly about 3 deviations far
  const reach = 3 * (effect.preset === "blur" ? effect.amount : effect.blur) + outline;

  const [dx, dy] = effect.preset === "shadow" ? [effect.dx, effect.dy] : [0, 0];

  return {
    x: box.x - reach + Math.min(0, dx),
    y: box.y - reach + Math.min(0, dy),
    width: box.width + reach * 2 + Math.abs(dx),
    height: box.height + reach * 2 + Math.abs(dy),
  };
}

export function buildFilter(id: string, effect: Effect, box: Rect, outline: number): FilterNode {
  const region = regionFor(effect, box, outline);

  const attributes = {
    id,
    filterUnits: "userSpaceOnUse",
    x: n(region.x),
    y: n(region.y),
    width: n(region.width),
    height: n(region.height),
  };

  const child: FilterNode =
    effect.preset === "blur"
      ? { name: "feGaussianBlur", attributes: { stdDeviation: n(effect.amount) }, children: [] }
      : {
          name: "feDropShadow",
          attributes: {
            dx: n(effect.preset === "shadow" ? effect.dx : 0),
            dy: n(effect.preset === "shadow" ? effect.dy : 0),
            stdDeviation: n(effect.blur),
            "flood-color": effect.color,
            "flood-opacity": n(effect.opacity),
          },
          children: [],
        };

  return { name: "filter", attributes, children: [child] };
}

/** Only the exact structure written by buildFilter, anything more is somebody's own filter */
export function recogniseFilter({ attributes, children }: FilterNode): Effect | "custom" {
  const allowed = ["id", "filterUnits", "x", "y", "width", "height"];

  const [only, ...rest] = children;

  if (
    !only ||
    rest.length > 0 ||
    only.children.length > 0 ||
    attributes.filterUnits !== "userSpaceOnUse" ||
    Object.keys(attributes).some((name) => !allowed.includes(name))
  ) {
    return "custom";
  }

  const keys = Object.keys(only.attributes).sort().join();

  const value = (name: string): number => Number(only.attributes[name]);

  const known = (names: string[]): boolean => names.every((name) => Number.isFinite(value(name)));

  if (only.name === "feGaussianBlur" && keys === "stdDeviation" && known(["stdDeviation"])) {
    return { preset: "blur", amount: value("stdDeviation") };
  }

  if (
    only.name === "feDropShadow" &&
    keys === "dx,dy,flood-color,flood-opacity,stdDeviation" &&
    known(["dx", "dy", "stdDeviation", "flood-opacity"])
  ) {
    const common = {
      blur: value("stdDeviation"),
      color: only.attributes["flood-color"],
      opacity: value("flood-opacity"),
    };

    return value("dx") === 0 && value("dy") === 0
      ? { preset: "glow", ...common }
      : { preset: "shadow", dx: value("dx"), dy: value("dy"), ...common };
  }

  return "custom";
}
