/**
 * Unit tests of smoke.lib.ts. Their real purpose: prove that a *.lib.ts imported by a browser page
 * is imported by node directly as .ts too, and that lz-string works in node through its own import
 * while the browser gets it as a classic script (functions are injected in both cases).
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test smoke.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import LZString from "lz-string";

import { add, roundTrip } from "./smoke.lib.ts";

describe("smoke.lib.test.ts", () => {
  it("add", () => {
    assert.strictEqual(add(2, 3), 5);
  });

  it("roundTrip with lz-string imported the node way", () => {
    const result = roundTrip('<svg viewBox="0 0 24 24"><path d="M0 0L1 1"/></svg>', {
      compress: LZString.compressToEncodedURIComponent,
      decompress: LZString.decompressFromEncodedURIComponent,
    });

    assert.strictEqual(result.ok, true);

    assert.match(result.compressed, /^[A-Za-z0-9+\-$]+$/);
  });

  it("roundTrip reports failure of a broken codec", () => {
    const result = roundTrip("abc", { compress: (value) => value, decompress: () => null });

    assert.strictEqual(result.ok, false);
  });
});
