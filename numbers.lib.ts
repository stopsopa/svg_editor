/** How fast a number changes when its field is dragged. Used by numbers.ts */

/** a long, but comfortable move of the mouse */
const LONG_MOVE_PX = 200;

/** Step 1, 0.1, 0.01... and pixels for one step, so the whole move changes the value by about the range */
export function dragStep(range: number): { step: number; pixels: number } {
  const wanted = (range > 0 ? range : 1) / LONG_MOVE_PX;

  const step = Math.min(1, Number((10 ** Math.ceil(Math.log10(wanted) - 1e-9)).toPrecision(1)));

  return { step, pixels: Math.max(1, Math.round(step / wanted)) };
}
