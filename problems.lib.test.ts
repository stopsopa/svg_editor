/**
 * Unit tests of the pure core of problems.lib.ts: the live store and reading of line / column
 * from xml error texts of different browsers.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test problems.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { createProblems, parseXmlError } from "./problems.lib.ts";

describe("problems.lib.test.ts: store", () => {
  it("empty store", () => {
    const problems = createProblems();

    assert.deepStrictEqual(problems.list(), []);

    assert.deepStrictEqual(problems.summary(), { errors: 0, warnings: 0, infos: 0, worst: null });
  });

  it("set replaces all entries of one source and leaves the others", () => {
    const problems = createProblems();

    problems.set("sanitiser", [
      { severity: "warning", message: "removed <script>" },
      { severity: "warning", message: "removed attribute onclick" },
    ]);

    problems.set("xml", [{ severity: "error", message: "not closed", line: 4, column: 17 }]);

    assert.deepStrictEqual(problems.summary(), { errors: 1, warnings: 2, infos: 0, worst: "error" });

    problems.set("sanitiser", [{ severity: "warning", message: "removed <script>" }]);

    assert.deepStrictEqual(
      problems.list().map((entry) => `${entry.source}:${entry.message}`),
      ["xml:not closed", "sanitiser:removed <script>"],
    );

    problems.set("xml", []);

    assert.deepStrictEqual(problems.summary(), { errors: 0, warnings: 1, infos: 0, worst: "warning" });
  });

  it("errors first, then warnings, then infos, order of reporting kept inside", () => {
    const problems = createProblems();

    problems.set("frame", [{ severity: "info", message: "no frame" }]);

    problems.set("a", [
      { severity: "warning", message: "w1" },
      { severity: "error", message: "e1" },
    ]);

    problems.set("b", [
      { severity: "error", message: "e2" },
      { severity: "warning", message: "w2" },
    ]);

    assert.deepStrictEqual(problems.list().map((entry) => entry.message), ["e1", "e2", "w1", "w2", "no frame"]);

    assert.strictEqual(problems.summary().worst, "error");
  });

  it("listeners hear real changes only", () => {
    const problems = createProblems();

    let heard = 0;

    const stop = problems.subscribe(() => (heard += 1));

    problems.set("xml", [{ severity: "error", message: "x" }]);

    problems.set("xml", [{ severity: "error", message: "x" }]);

    assert.strictEqual(heard, 1);

    problems.set("xml", []);

    problems.set("xml", []);

    assert.strictEqual(heard, 2);

    stop();

    problems.set("xml", [{ severity: "error", message: "y" }]);

    assert.strictEqual(heard, 2);
  });

  it("the store keeps its own copies", () => {
    const problems = createProblems();

    const entry = { severity: "error" as const, message: "x" };

    problems.set("xml", [entry]);

    entry.message = "changed";

    assert.strictEqual(problems.list()[0].message, "x");
  });
});

describe("problems.lib.test.ts: parseXmlError", () => {
  it("chrome and safari", () => {
    assert.deepStrictEqual(
      parseXmlError("This page contains the following errors:error on line 4 at column 17: Opening and ending tag mismatch: path line 3 and svg\nBelow is a rendering of the page up to the first error."),
      { message: "Opening and ending tag mismatch: path line 3 and svg", line: 4, column: 17 },
    );
  });

  it("firefox", () => {
    assert.deepStrictEqual(parseXmlError("XML Parsing Error: not well-formed\nLocation: http://localhost/\nLine Number 2, Column 31:<svg ..."), {
      message: "not well-formed",
      line: 2,
      column: 31,
    });
  });

  it("text without a position keeps its first line", () => {
    assert.deepStrictEqual(parseXmlError("the root element has to be <svg>\nmore"), { message: "the root element has to be <svg>" });

    assert.deepStrictEqual(parseXmlError(""), { message: "the text is not well formed xml" });
  });
});
