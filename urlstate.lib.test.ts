/**
 * Unit tests of urlstate.lib.ts with the in-memory location of queryparams and the real lz-string
 * (imported the node way; the browser gets the same functions from the classic script).
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test urlstate.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import LZString from "lz-string";

import { createMemoryLocation } from "./queryparams/core/locationStore.ts";
import { createUrlState, linkTooLong } from "./urlstate.lib.ts";

const codec = { compress: LZString.compressToEncodedURIComponent, decompress: LZString.decompressFromEncodedURIComponent };

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4 L20 4 L20 20 Z"/></svg>';

describe("urlstate.lib.test.ts", () => {
  it("empty link carries no document", () => {
    const url = createUrlState({ param: "svg", codec, location: createMemoryLocation("") });

    assert.strictEqual(url.read(), "");

    assert.strictEqual(url.searchLength(), 0);
  });

  it("written document is in the link, compressed, and reads back identical", () => {
    const location = createMemoryLocation("");

    const url = createUrlState({ param: "svg", codec, location });

    url.write(SVG);

    const search = location.getSearch();

    assert.match(search, /^\?svg=[A-Za-z0-9+\-$]+$/);

    assert.ok(!search.includes("viewBox"), "the text is not readable in the link");

    assert.strictEqual(url.read(), SVG);

    assert.strictEqual(url.searchLength(), search.length);

    // a fresh page opened with that link gets the same document
    const reopened = createUrlState({ param: "svg", codec, location: createMemoryLocation(search) });

    assert.strictEqual(reopened.read(), SVG);
  });

  it("other params of the link are left alone", () => {
    const location = createMemoryLocation("?x=1&y=2");

    const url = createUrlState({ param: "svg", codec, location });

    url.write(SVG);

    assert.match(location.getSearch(), /^\?x=1&y=2&svg=/);

    url.write("");

    assert.strictEqual(location.getSearch(), "?x=1&y=2");
  });

  it("damaged value reads as no document", () => {
    for (const search of ["?svg=%%%", "?svg=notcompressed!!", "?svg="]) {
      const url = createUrlState({ param: "svg", codec, location: createMemoryLocation(search) });

      assert.strictEqual(url.read(), "", search);
    }
  });

  it("unicode and long documents survive", () => {
    const location = createMemoryLocation("");

    const url = createUrlState({ param: "svg", codec, location });

    const long = `<svg xmlns="http://www.w3.org/2000/svg"><title>zażółć gęślą jaźń ✓</title>${'<path d="M0 0 L10 10"/>'.repeat(300)}</svg>`;

    url.write(long);

    assert.strictEqual(url.read(), long);

    // repeated content compresses well
    assert.ok(location.getSearch().length < long.length / 5);
  });

  it("another key", () => {
    const location = createMemoryLocation("");

    const url = createUrlState({ param: "d", codec, location });

    url.write(SVG);

    assert.match(location.getSearch(), /^\?d=/);
  });

  it("linkTooLong", () => {
    assert.strictEqual(linkTooLong(6000, 6000), false);

    assert.strictEqual(linkTooLong(6001, 6000), true);
  });
});
