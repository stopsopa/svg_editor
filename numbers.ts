/**
 * Fields with a number in the look of gcp-css, changed by typing or by dragging left / right on them.
 *
 * Dragging itself is done by gcp-css-number.js, which has to be on the page: it moves the value by a step for every
 * few pixels. Here is what it can't know: how big a step is reasonable. A field says how much one long move should
 * change (range), so a small icon and a big poster, or opacity and a percent, are equally easy to set.
 *
 * The step is set only for the time of dragging. Without it any fraction can be typed.
 */
import { escapeHtml } from "./common.ts";
import { dragStep } from "./numbers.lib.ts";

export type NumberField = {
  testid: string;
  label: string;
  value?: string | number;
  /** change of the value after moving the mouse by 200 pixels */
  range?: number;
  min?: number;
  max?: number;
  /** dragging never gets to 0 */
  positive?: boolean;
  /** data-* used by the panel */
  data?: Record<string, string>;
};

const attribute = (name: string, value: string | number | undefined): string =>
  value === undefined ? "" : ` ${name}="${escapeHtml(String(value))}"`;

/** Attributes of an <input>, for a field which has its own markup */
export const dragAttributes = ({ range = 100, min, max, positive }: Partial<NumberField>): string =>
  `type="number" step="any" placeholder=" " data-gcp-number data-range="${range}"${attribute("min", min)}${attribute("max", max)}${positive ? " data-positive" : ""}`;

export function numberField({ testid, label, value, data = {}, ...rest }: NumberField): string {
  const more = Object.entries(data)
    .map(([name, text]) => attribute(`data-${name}`, text))
    .join("");

  return `<div class="gcp-css input-wrapper compact"><input ${dragAttributes(rest)} id="field-${testid}" data-testid="${testid}"${attribute("value", value)}${more} /><label for="field-${testid}">${escapeHtml(label)}</label></div>`;
}

/** Typing also sends "input", but a half of a number is not a number yet: it is finished by "change" */
export const isDragged = (event: Event): boolean =>
  event.target instanceof HTMLInputElement && event.target.type === "number" && !(event instanceof InputEvent);

let pressed: { input: HTMLInputElement; min: string } | null = null;

function release(): void {
  if (pressed) {
    pressed.input.step = "any";

    pressed.input.min = pressed.min;

    pressed = null;
  }
}

if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    ({ target }) => {
      release();

      if (target instanceof HTMLInputElement && target.matches("[data-gcp-number][data-range]")) {
        pressed = { input: target, min: target.min };

        const { step, pixels } = dragStep(Number(target.dataset.range));

        target.step = String(step);

        target.dataset.gcpNumberPixels = String(pixels);

        if (target.dataset.positive !== undefined) {
          target.min = String(step);
        }
      }
    },
    { capture: true },
  );

  // before gcp-css-number.js sends "change"
  ["pointerup", "pointercancel"].forEach((name) => document.addEventListener(name, release, { capture: true }));
}
