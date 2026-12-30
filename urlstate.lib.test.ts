// Unit tests of urlstate.lib.ts. Run only this file: node --test urlstate.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import LZString from "lz-string";
import { createMemoryLocation } from "./queryparams/core/locationStore.ts";
import { createUrlState } from "./urlstate.lib.ts";

const create = (search = "", debounceMs = 5) => {
  const location = createMemoryLocation(search);
  const state = createUrlState({
    param: "svg",
    debounceMs,
    compress: LZString.compressToEncodedURIComponent,
    decompress: LZString.decompressFromEncodedURIComponent,
    location,
  });
  return { location, state };
};

describe("urlstate", () => {
  it("every icon survives the way through the url", () => {
    for (const file of fs.readdirSync("fixtures").filter((f) => f.endsWith(".svg"))) {
      const svg = `${fs.readFileSync(`fixtures/${file}`, "utf8")}<!-- żółć 😀 -->`;
      const { state, location } = create("?x=1");
      state.write(svg);
      state.flush();
      assert.match(location.getSearch(), /x=1/);
      assert.strictEqual(create(location.getSearch()).state.read(), svg);
    }
  });

  it("nothing and damaged value", () => {
    assert.strictEqual(create().state.read(), null);
    assert.strictEqual(create().state.broken(), false);
    const { state } = create("?svg=%00%00zzz");
    assert.strictEqual(state.read(), null);
    assert.strictEqual(state.broken(), true);
  });

  it("many writes, one change of the url", async () => {
    const { state, location } = create();
    let changes = 0;
    location.subscribe(() => (changes += 1));
    for (const text of ["a", "ab", "abc"]) {
      state.write(text);
    }
    assert.strictEqual(location.getSearch(), "");
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.strictEqual(state.read(), "abc");
    assert.strictEqual(changes, 1);
  });
});
