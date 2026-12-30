/**
 * Page script of smoke.html - the "setup smoke test" case study (PLAN.md section 9, P1).
 * Runs one check per thing the toolchain has to get right and prints the result into a table,
 * every cell with data-testid so smoke.e2e.ts can read it.
 *
 * Checks:
 *   1. ts-import   : a .ts file importing another .ts file works in the browser after transpilation
 *   2. config      : config.json downloaded with fetch and validated before the page started
 *   3. dompurify   : npm package loaded through importmap removes a script from svg
 *   4. idiomorph   : npm package loaded through importmap morphs a tree keeping element identity
 *   5. lzstring    : classic script defines global LZString, round trip through injected functions
 *   6. csp         : inline script is blocked by Content-Security-Policy
 */
import DOMPurify from "dompurify";
import { Idiomorph } from "idiomorph";

import { boot, el } from "./common.ts";
import { add, roundTrip } from "./smoke.lib.ts";

type LZ = {
  compressToEncodedURIComponent: (value: string) => string;
  decompressFromEncodedURIComponent: (value: string) => string | null;
};

boot("smoke", (config) => {
  const body = document.querySelector('[data-testid="smoke-results"]') as HTMLElement;

  function row(id: string, proves: string, run: () => string): void {
    let result = "";

    let ok = "true";

    try {
      result = run();
    } catch (error) {
      result = `ERROR: ${String(error)}`;

      ok = "false";
    }

    body.append(
      el("tr", { "data-testid": `smoke-row-${id}`, "data-ok": ok }, [
        el("td", {}, [id]),
        el("td", {}, [proves]),
        el("td", { "data-testid": `smoke-${id}` }, [result]),
      ]),
    );
  }

  row("ts-import", "smoke.ts imports smoke.lib.ts, tsc rewrote the import to .js", () => String(add(2, 3)));

  row("config", "config.json fetched and validated before start", () => String(config.precision.max));

  row("dompurify", "package through importmap: script removed, path kept", () => {
    const dirty = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><path d="M0 0L1 1"/></svg>';

    const clean = DOMPurify.sanitize(dirty, { USE_PROFILES: { svg: true } });

    return `${clean.includes("<script") ? "script kept" : "script removed"}, ${clean.includes("<path") ? "path kept" : "path lost"}`;
  });

  row("idiomorph", "package through importmap: attribute changed, element identity kept", () => {
    const live = el("div", {}, [el("span", { id: "a", "data-v": "1" }, ["one"])]);

    const before = live.querySelector("#a");

    const next = el("div", {}, [el("span", { id: "a", "data-v": "2" }, ["two"])]);

    Idiomorph.morph(live, next, { morphStyle: "innerHTML" });

    const after = live.querySelector("#a") as HTMLElement;

    return `${after.getAttribute("data-v")} ${after.textContent} ${before === after ? "same element" : "replaced"}`;
  });

  row("lzstring", "classic script global, used through injected functions", () => {
    const lz = (globalThis as unknown as { LZString: LZ }).LZString;

    const result = roundTrip('<svg viewBox="0 0 24 24"></svg>', {
      compress: lz.compressToEncodedURIComponent,
      decompress: lz.decompressFromEncodedURIComponent,
    });

    return result.ok ? `ok (${result.compressed.length} chars)` : "round trip failed";
  });

  row("csp", "inline script injected at runtime does not run", () => {
    const script = document.createElement("script");

    script.textContent = "window.__inlineRan = true;";

    document.head.append(script);

    script.remove();

    return (globalThis as unknown as { __inlineRan?: boolean }).__inlineRan === true ? "inline script ran" : "blocked";
  });
});
