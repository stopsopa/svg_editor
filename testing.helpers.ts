/**
 * Helpers of unit tests: repeatable random numbers (a failing random case has to be reproducible) and comparing floats.
 */
import assert from "node:assert";
import type { Point } from "./geometry.lib.ts";

/** mulberry32: the same seed gives the same numbers */
export function randomFrom(seed: number) {
  let state = seed;

  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;

    let t = Math.imul(state ^ (state >>> 15), 1 | state);

    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    between: (min: number, max: number): number => min + next() * (max - min),
    integer: (min: number, max: number): number => Math.floor(min + next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
    point: (size = 100): Point => ({ x: (next() - 0.5) * 2 * size, y: (next() - 0.5) * 2 * size }),
  };
}

export function closeTo(actual: number, expected: number, epsilon = 1e-6, message = ""): void {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message} expected ${expected}, got ${actual}`);
}

export function pointCloseTo(actual: Point, expected: Point, epsilon = 1e-6, message = ""): void {
  closeTo(actual.x, expected.x, epsilon, `${message} x:`);

  closeTo(actual.y, expected.y, epsilon, `${message} y:`);
}
