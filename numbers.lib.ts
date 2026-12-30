/** How much a number changes when its field is dragged. Used by numbers.ts */

/** Step 1, 0.1, 0.01... the biggest one with which a number of this range can be still set exactly */
export function dragStep(range: number): number {
  const wanted = (range > 0 ? range : 1) / 200;

  return Math.min(1, Number((10 ** Math.ceil(Math.log10(wanted) - 1e-9)).toPrecision(1)));
}
