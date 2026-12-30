/**
 * Unit tests of fileio.lib.ts (pure core): which files are refused before reading, what happens with
 * several files, name of the downloaded file, text of an empty document.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test fileio.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { checkFile, chooseFile, cleanFileName, emptyDocument, fileNameFor, looksLikeDocument } from "./fileio.lib.ts";

const max = 1000000;

describe("fileio.lib.test.ts", () => {
  it("svg by name or by type is accepted", () => {
    assert.deepStrictEqual(checkFile({ name: "icon.svg", type: "image/svg+xml", size: 500 }, max), { ok: true, reason: "" });

    assert.strictEqual(checkFile({ name: "ICON.SVG", type: "", size: 500 }, max).ok, true);

    assert.strictEqual(checkFile({ name: "download", type: "image/svg+xml", size: 500 }, max).ok, true);
  });

  it("not an svg file is refused with its name", () => {
    const check = checkFile({ name: "photo.png", type: "image/png", size: 500 }, max);

    assert.strictEqual(check.ok, false);

    assert.strictEqual(check.reason, '"photo.png" is not an SVG file');

    assert.strictEqual(checkFile({ name: "icon.svg.exe", type: "", size: 500 }, max).ok, false);
  });

  it("too big is refused with both sizes, the limit itself is fine", () => {
    assert.strictEqual(checkFile({ name: "a.svg", type: "", size: max }, max).ok, true);

    const check = checkFile({ name: "a.svg", type: "", size: 2500000 }, max);

    assert.strictEqual(check.ok, false);

    assert.strictEqual(check.reason, '"a.svg" is 2.4 MB, more than the limit of 976.6 kB');
  });

  it("empty file is refused", () => {
    assert.strictEqual(checkFile({ name: "a.svg", type: "", size: 0 }, max).reason, '"a.svg" is empty');
  });

  it("several files: the first is taken, the rest is named", () => {
    const a = { name: "a.svg", type: "", size: 1 };

    const b = { name: "b.svg", type: "", size: 1 };

    const c = { name: "c.png", type: "", size: 1 };

    assert.deepStrictEqual(chooseFile([a, b, c]), { file: a, skipped: ["b.svg", "c.png"] });

    assert.deepStrictEqual(chooseFile([a]), { file: a, skipped: [] });

    assert.deepStrictEqual(chooseFile([]), { file: null, skipped: [] });
  });

  it("file name is cleaned and always ends with .svg", () => {
    assert.strictEqual(cleanFileName("pencil"), "pencil.svg");

    assert.strictEqual(cleanFileName("pencil.svg"), "pencil.svg");

    assert.strictEqual(cleanFileName("  My icon  v2 "), "My-icon-v2.svg");

    assert.strictEqual(cleanFileName("../../etc/passwd"), "etc-passwd.svg");

    assert.strictEqual(cleanFileName('a<b>:c"d|e?f*g'), "a-b-c-d-e-f-g.svg");

    assert.strictEqual(cleanFileName(".hidden"), "hidden.svg");

    assert.strictEqual(cleanFileName("   "), null);

    assert.strictEqual(cleanFileName("///"), null);

    assert.strictEqual((cleanFileName("x".repeat(200)) as string).length, 84);
  });

  it("name of the download: id, then title, then the default", () => {
    assert.strictEqual(fileNameFor({ id: "pencil", title: "Edit" }, "icon.svg"), "pencil.svg");

    assert.strictEqual(fileNameFor({ id: null, title: "Edit document" }, "icon.svg"), "Edit-document.svg");

    assert.strictEqual(fileNameFor({ id: "", title: "  " }, "icon.svg"), "icon.svg");

    assert.strictEqual(fileNameFor({ id: "//", title: null }, ""), "icon.svg");
  });

  it("empty document of a size", () => {
    assert.strictEqual(emptyDocument(24, 24), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"></svg>');

    assert.strictEqual(emptyDocument(16.5, 8), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16.5 8"></svg>');

    for (const [width, height] of [
      [0, 24],
      [24, -1],
      [Number.NaN, 24],
      [24, Number.POSITIVE_INFINITY],
    ]) {
      assert.throws(() => emptyDocument(width, height), /two positive numbers/);
    }
  });

  it("only text with an svg element is tried as a pasted document", () => {
    assert.strictEqual(looksLikeDocument('<svg xmlns="http://www.w3.org/2000/svg"/>'), true);

    assert.strictEqual(looksLikeDocument('<?xml version="1.0"?>\n<svg>'), true);

    assert.strictEqual(looksLikeDocument('<path d="M0 0"/>'), false);

    assert.strictEqual(looksLikeDocument("just some text about svgs"), false);

    // copied in this editor: a fragment to add, not a document to open
    assert.strictEqual(looksLikeDocument('<svg xmlns="http://www.w3.org/2000/svg" data-svg-editor-fragment="1"><rect/></svg>'), false);
  });
});
