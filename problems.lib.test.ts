// Unit tests of problems.lib.ts. Run only this file: node --test problems.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import { createProblems, parseXmlError } from "./problems.lib.ts";

describe("problems", () => {
  it("each report replaces the previous one of the same source", () => {
    const problems = createProblems();
    let calls = 0;
    const stop = problems.subscribe(() => (calls += 1));
    problems.set("sanitiser", [{ severity: "warning", message: "a" }]);
    problems.set("xml", [{ severity: "error", message: "b", line: 2 }]);
    assert.deepStrictEqual(
      problems.list().map((p) => `${p.source}:${p.message}`),
      ["xml:b", "sanitiser:a"],
    );
    assert.deepStrictEqual(problems.counts(), { error: 1, warning: 1, info: 0 });
    problems.set("xml", []);
    problems.set("xml", []); // nothing changed, nobody is called
    assert.deepStrictEqual(problems.counts(), { error: 0, warning: 1, info: 0 });
    assert.strictEqual(calls, 3);
    stop();
    problems.set("sanitiser", []);
    assert.strictEqual(calls, 3);
  });

  it("reads errors of all browsers", () => {
    assert.deepStrictEqual(
      parseXmlError(
        "This page contains the following errors:error on line 4 at column 17: Opening and ending tag mismatch: g line 3 and svg\nBelow is a rendering of the page up to the first error.",
      ),
      { message: "Opening and ending tag mismatch: g line 3 and svg", line: 4, column: 17 },
    );
    assert.deepStrictEqual(
      parseXmlError(
        "XML Parsing Error: mismatched tag. Expected: </g>.\nLocation: http://localhost/\nLine Number 3, Column 5:</svg>\n----^",
      ),
      { message: "mismatched tag. Expected: </g>.", line: 3, column: 5 },
    );
    assert.deepStrictEqual(parseXmlError(""), { message: "the document is not valid XML" });
  });
});
