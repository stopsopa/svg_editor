/**
 * Unit tests of the pure core of overlay.lib.ts: conversion to overlay coordinates, hit zone size,
 * outlines of anchor marks, coalescing of redraws. Everything touching the DOM is tested by overlay.e2e.ts.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test overlay.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { anchorOutline, createScheduler, hitRadius, layerNames, toOverlayPoint } from "./overlay.lib.ts";

describe("overlay.lib.test.ts: pure core", () => {
  it("toOverlayPoint subtracts the corner of the overlay", () => {
    assert.deepStrictEqual(toOverlayPoint({ x: 120, y: 70 }, { left: 100, top: 20 }), { x: 20, y: 50 });
  });

  it("hit zone is never smaller than the mark", () => {
    assert.strictEqual(hitRadius(8, 6), 6);

    assert.strictEqual(hitRadius(20, 6), 10);

    assert.strictEqual(hitRadius(8, 0), 4);
  });

  it("layers have fixed order", () => {
    assert.deepStrictEqual([...layerNames], ["viewport", "selection", "transform", "bezier", "pen", "guides"]);
  });

  it("outline of every shape is centred and has the given size", () => {
    const center = { x: 50, y: 30 };

    assert.strictEqual(anchorOutline("square", center, 8), "M46 26 H54 V34 H46 Z");

    assert.strictEqual(anchorOutline("diamond", center, 8), "M50 25 L55 30 L50 35 L45 30 Z");

    assert.strictEqual(anchorOutline("circle", center, 8), "M46 30 A4 4 0 1 0 54 30 A4 4 0 1 0 46 30 Z");
  });
});

describe("overlay.lib.test.ts: scheduler", () => {
  function fakeFrames(): { request: (callback: () => void) => number; cancel: (handle: number) => void; tick: () => void; queued: () => number } {
    let next = 1;

    const callbacks = new Map<number, () => void>();

    return {
      request: (callback) => {
        callbacks.set(next, callback);

        next += 1;

        return next - 1;
      },
      cancel: (handle) => {
        callbacks.delete(handle);
      },
      tick: () => {
        const current = [...callbacks.values()];

        callbacks.clear();

        for (const callback of current) {
          callback();
        }
      },
      queued: () => callbacks.size,
    };
  }

  it("many schedule calls give one run per frame", () => {
    const frames = fakeFrames();

    let runs = 0;

    const scheduler = createScheduler(() => (runs += 1), frames.request, frames.cancel);

    scheduler.schedule();

    scheduler.schedule();

    scheduler.schedule();

    assert.strictEqual(frames.queued(), 1);

    assert.strictEqual(scheduler.pending(), true);

    assert.strictEqual(runs, 0);

    frames.tick();

    assert.strictEqual(runs, 1);

    assert.strictEqual(scheduler.pending(), false);

    scheduler.schedule();

    frames.tick();

    assert.strictEqual(runs, 2);
  });

  it("flush runs at once and cancels the queued frame", () => {
    const frames = fakeFrames();

    let runs = 0;

    const scheduler = createScheduler(() => (runs += 1), frames.request, frames.cancel);

    scheduler.schedule();

    scheduler.flush();

    assert.strictEqual(runs, 1);

    assert.strictEqual(frames.queued(), 0);

    frames.tick();

    assert.strictEqual(runs, 1);

    scheduler.flush();

    assert.strictEqual(runs, 2);
  });

  it("cancel drops the queued run", () => {
    const frames = fakeFrames();

    let runs = 0;

    const scheduler = createScheduler(() => (runs += 1), frames.request, frames.cancel);

    scheduler.schedule();

    scheduler.cancel();

    frames.tick();

    assert.strictEqual(runs, 0);

    assert.strictEqual(scheduler.pending(), false);
  });

  it("schedule from inside of a run queues the next frame", () => {
    const frames = fakeFrames();

    let runs = 0;

    const scheduler = createScheduler(
      () => {
        runs += 1;

        if (runs === 1) {
          scheduler.schedule();
        }
      },
      frames.request,
      frames.cancel,
    );

    scheduler.schedule();

    frames.tick();

    assert.strictEqual(runs, 1);

    assert.strictEqual(frames.queued(), 1);

    frames.tick();

    assert.strictEqual(runs, 2);
  });
});
