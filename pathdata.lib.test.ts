// Unit tests of pathdata.lib.ts. Run only this file: node --test pathdata.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { add, distance, type Point } from "./geometry.lib.ts";
import { parsePath, toAbsolute, writePath, type Absolute } from "./pathdata.lib.ts";
import { pointCloseTo, randomFrom } from "./testing.helpers.ts";

const TAB = "M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z";

/** what tools do: the anchor at the end of a segment moves together with its handles */
function moveAnchor(path: Absolute[], index: number, delta: Point): Absolute[] {
  return path.map((s, i) => {
    let next = s;
    if (i === index && s.type !== "Z") {
      next = { ...next, to: add(s.to, delta), ...(s.type === "C" ? { c2: add(s.c2, delta) } : {}) } as Absolute;
    }
    if (i === index + 1 && next.type === "C") {
      next = { ...next, c1: add(next.c1, delta) };
    }
    return next;
  });
}

const edit = (d: string, index: number, delta: Point, decimals = 3) =>
  writePath(moveAnchor(toAbsolute(parsePath(d)), index, delta), decimals);

function assertGeometry(actual: Absolute[], expected: Absolute[], epsilon: number, message: string): void {
  assert.strictEqual(actual.length, expected.length, message);
  actual.forEach((a, i) => {
    const e = expected[i];
    assert.strictEqual(a.type, e.type, message);
    if (e.type !== "Z") {
      pointCloseTo(a.to, e.to, epsilon, `${message} [${i}] to`);
    }
    if (a.type === "C" && e.type === "C") {
      // mirrored handles of S and T sum up errors of rounding of three points
      pointCloseTo(a.c1, e.c1, epsilon * 9, `${message} [${i}] c1`);
      pointCloseTo(a.c2, e.c2, epsilon * 9, `${message} [${i}] c2`);
    }
    if (a.type === "A" && e.type === "A") {
      assert.deepStrictEqual(a.arc, e.arc, message);
    }
  });
}

function randomPath(random: ReturnType<typeof randomFrom>): string {
  const n = () =>
    random.next() < 0.3 ? String(random.integer(-50, 50)) : random.between(-50, 50).toFixed(random.integer(1, 4));
  const args: Record<string, () => string[]> = {
    M: () => [n(), n()],
    L: () => [n(), n()],
    H: () => [n()],
    V: () => [n()],
    C: () => [n(), n(), n(), n(), n(), n()],
    S: () => [n(), n(), n(), n()],
    Q: () => [n(), n(), n(), n()],
    T: () => [n(), n()],
    A: () => ["12", "7.5", "30", random.pick(["0", "1"]), random.pick(["0", "1"]), n(), n()],
    Z: () => [],
  };
  // compact: "1.5.5" and "1-2" are two numbers
  const join = (list: string[]) =>
    list.reduce((all, v) => {
      const glued = v.startsWith("-") || (v.startsWith(".") && /\.\d+$/.test(all.split(/[ ,-]/).pop() as string));
      return all + (all === "" || (glued && random.next() < 0.5) ? "" : random.pick([" ", ",", " , "])) + v;
    }, "");
  let d = `${random.pick(["M", "m", " M "])}${join(args.M())}`;
  const count = random.integer(2, 9);
  for (let i = 0; i < count; i += 1) {
    const letter = random.pick([..."LHVCSQTAZMLCST"]);
    const cased = random.next() < 0.5 ? letter.toLowerCase() : letter;
    const lists = [args[letter]()];
    while (letter !== "Z" && random.next() < 0.3) {
      lists.push(args[letter]());
    }
    const body = lists
      .map(join)
      .reduce((all, v) => all + (all === "" || v.startsWith("-") ? "" : random.pick([" ", ","])) + v, "");
    d += random.pick(["", " ", "\n"]) + cased + random.pick(["", " "]) + body;
  }
  return d;
}

describe("pathdata", () => {
  it("parses compact forms, flags and repeated commands", () => {
    assert.deepStrictEqual(
      parsePath("m1.5.5-2 3a1 1 0 011-.5zl1e1 2").map((s) => [s.letter, s.args, s.implicit]),
      [
        ["m", [1.5, 0.5], false],
        ["l", [-2, 3], true],
        ["a", [1, 1, 0, 0, 1, 1, -0.5], false],
        ["z", [], false],
        ["l", [10, 2], false],
      ],
    );
    for (const broken of ["L1 1", "M1", "M1 1 X", "M1 1 L 2", "M0 0 A1 1 0 2 0 1 1", "M,1 1"]) {
      assert.throws(() => parsePath(broken), /^Error: path:/, broken);
    }
    assert.deepStrictEqual(parsePath(" "), []);
  });

  it("untouched path is the same string", () => {
    const random = randomFrom(10);
    const list = Array.from({ length: 3000 }, () => randomPath(random));
    for (const file of fs.readdirSync("fixtures").filter((f) => f.endsWith(".svg"))) {
      list.push(...[...fs.readFileSync(`fixtures/${file}`, "utf8").matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]));
    }
    for (const d of list) {
      const segments = parsePath(d);
      assert.strictEqual(segments.map((s) => s.text).join(""), d);
      const written = writePath(toAbsolute(segments), 3);
      assert.strictEqual(written.d, d);
      assert.deepStrictEqual(written.changes, []);
    }
  });

  it("examples from the plan", () => {
    // corner moved by 5 to the right: h stays h, v can't express a slanted line
    assert.strictEqual(edit(TAB, 1, { x: 5, y: 0 }).d, "M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 H10 z");
    // arc stays an arc
    assert.strictEqual(edit(TAB, 3, { x: 0, y: 5 }).d, "M10 10 h80 v30 a10 10 0 0 1 -10 15 L10 50 z");
    assert.deepStrictEqual(
      edit(TAB, 1, { x: 5, y: 0 }).changes.map((c) => c.rule),
      ["kept h", "v → l"],
    );
  });

  it("changes point to the changed pieces of text", () => {
    const { d, changes } = edit(TAB, 1, { x: 5, y: 0 });
    assert.deepStrictEqual(
      changes.map((c) => d.slice(c.start, c.end)),
      ["h85", "l-5 30"],
    );
  });

  it("S and T are expanded when the segment they borrow a handle from changes", () => {
    const path = toAbsolute(parsePath("M0 0 C0 10 10 10 10 0 S20 -10 20 0"));
    path[1] = { ...path[1], c2: { x: 8, y: 12 } } as Absolute;
    assert.strictEqual(writePath(path, 3).d, "M0 0 C0 10 8 12 10 0 C10 -10 20 -10 20 0");
    // anchor moved with its handles: reflection is still true, s stays s
    assert.match(edit("M0 0 C0 10 10 10 10 0 S20 -10 20 0", 1, { x: 1, y: 1 }).d, /S20 -10 20 0$/);
  });

  it("repeated command gets its letter when the previous one changed", () => {
    assert.strictEqual(edit("M0 0 H10 20 30", 1, { x: 0, y: 5 }).d, "M0 0 L10 5 L20 0 H30");
    assert.strictEqual(edit("M0 0h10,20,30", 1, { x: 0, y: 5 }).d, "M0 0l10 5 l20 -5 h30");
  });

  // the main invariant: thousands of random edits of random paths
  it("result has exactly the wanted geometry and only the neighbourhood of the edit is rewritten", () => {
    const random = randomFrom(20);
    for (let n = 0; n < 20000; n += 1) {
      const d = randomPath(random);
      const segments = parsePath(d);
      const index = random.integer(0, segments.length - 1);
      const wanted = moveAnchor(toAbsolute(segments), index, random.point(20));
      const { d: written, changes } = writePath(wanted, 3);
      const message = `${JSON.stringify(d)} [${index}] -> ${JSON.stringify(written)}`;
      const again = parsePath(written);
      assertGeometry(toAbsolute(again), wanted, 0.00051, message);

      const letterOf = (i: number) => segments[i]?.letter.toUpperCase();
      // T loses its handle when the command before stops being quadratic
      const allowed = new Set([index, index + 1, index + 2]);
      if (letterOf(index) === "M") {
        // after z the pen returns to the moved beginning
        for (let i = index + 1; i < segments.length && letterOf(i) !== "M"; i += 1) {
          if (letterOf(i) === "Z") {
            allowed.add(i + 1).add(i + 2);
          }
        }
        const next = segments.findIndex((_, i) => i > index && letterOf(i) === "M");
        if (next !== -1) {
          allowed.add(next);
        }
      }
      for (const change of changes) {
        assert.ok(allowed.has(change.index), `segment ${change.index} should not change: ${message}`);
      }
      segments.forEach((s, i) => {
        if (!changes.some((c) => c.index === i)) {
          const clean = (text: string) => text.replace(/^[a-zA-Z]|[\s,]+$/g, "").trim();
          assert.strictEqual(clean(again[i].text.trim()), clean(s.text.trim()), message);
        }
      });
    }
  });

  it("moving everything keeps every command", () => {
    const d = "M0 0 C0 10 10 10 10 0 S20 -10 20 0 Q25 10 30 0 T40 0 T50 0 A5 5 0 0 1 60 0 H70 V10 L0 10 Z";
    const delta = { x: 1.23456, y: 2.34567 };
    const all = toAbsolute(parsePath(d)).map(
      (s) =>
        ({
          ...s,
          to: add(s.to, delta),
          ...(s.type === "C" ? { c1: add(s.c1, delta), c2: add(s.c2, delta) } : {}),
        }) as Absolute,
    );
    assert.strictEqual(writePath(all, 1).d.replace(/[^a-zA-Z]/g, ""), "MCSQTTAHVLZ");
  });

  it("chain of edits doesn't drift", () => {
    const random = randomFrom(30);
    for (let n = 0; n < 300; n += 1) {
      let d = randomPath(random);
      const before = toAbsolute(parsePath(d));
      for (let k = 0; k < 30; k += 1) {
        d = edit(d, 1, { x: k % 2 ? -7 : 7, y: k % 2 ? 3 : -3 }).d;
      }
      const after = toAbsolute(parsePath(d));
      before.forEach((s, i) => {
        if (s.type !== "Z") {
          assert.ok(distance(s.to, after[i].to) < 0.02, d);
        }
      });
    }
  });
});
