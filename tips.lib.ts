/**
 * Long tips of sharp corners (stroke-miterlimit) said in words which can be understood.
 *
 * In the file it is a number: how many times longer than the thickness of the line a tip can be before it is cut off.
 * Nobody thinks this way about a drawing: for most numbers nothing changes, and it is not visible why. So the user
 * chooses how sharp a corner has to be to lose its tip, and the number is counted from it here.
 */

/** Length of the tip of a corner, 1 = thickness of the line */
export const tipLength = (degrees: number): number => 1 / Math.sin((degrees * Math.PI) / 360);

/** The biggest corner which loses its tip. Reversed tipLength() */
export const cutAngle = (limit: number): number => (limit <= 1 ? 180 : (Math.asin(1 / limit) * 360) / Math.PI);

export type TipChoice = { limit: number; label: string };

/** Limits are a bit smaller than tipLength(), so the corner from the label is cut too */
export const TIP_CHOICES: TipChoice[] = [
  { limit: 100, label: "never" },
  { limit: 7.6, label: "15° and sharper" },
  { limit: 4, label: "29° and sharper (usual)" },
  { limit: 1.99, label: "60° and sharper" },
  { limit: 1.41, label: "90° and sharper" },
];

export const isCut = (degrees: number, limit: number): boolean => tipLength(degrees) > limit;

/** Choices for a select. A number from somebody's file is one more choice, it is not changed to a similar one */
export function tipOptions(limit: number): [string, string][] {
  const options = TIP_CHOICES.map((c): [string, string] => [String(c.limit), c.label]);

  if (TIP_CHOICES.some((c) => c.limit === limit)) {
    return options;
  }

  const angle = cutAngle(limit);

  return [
    [String(limit), angle >= 180 ? "all corners" : `${Number(angle.toFixed(1))}° and sharper (from the file)`],
    ...options,
  ];
}
