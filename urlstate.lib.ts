/**
 * URL state: the svg is always kept in the link, compressed, so the link is a backup which can be copied
 * anywhere at any moment (PLAN.md section 4, "urlstate").
 *
 *   https://.../index.html?svg=<the document compressed with lz-string>
 *
 * Built on queryparams (copied from the queryparams-vanilla skill): this lib only describes the one param -
 * how the text is compressed for the url and read back - and reports the length of the link.
 * The payload stays in the query string (decided: the editor is for simple icons; servers refuse request lines
 * longer than about 8000 characters, so a warning is raised before that, at url.warnLength).
 *
 * lz-string cannot be imported in the browser (it ships no ES module, it is loaded as a classic script),
 * so its two functions are passed in. The page gives globalThis.LZString, a node test the package itself.
 *
 * Pure description + thin store. Tested in node with the in-memory location of queryparams
 * (urlstate.lib.test.ts) and in the editor's e2e. Lib-only module.
 *
 * Usage:
 *
 *   const url = createUrlState({ param: "svg", codec: { compress, decompress } });
 *   const text = url.read();            // "" when the link carries no (or a damaged) document
 *   url.write(text);                    // the link now carries it
 */
import { createLocationStore } from "./queryparams/core/locationStore.ts";
import { createQueryParams } from "./queryparams/core/queryParams.ts";
import type { QueryLocation } from "./queryparams/core/queryParams.ts";

export type Codec = { compress: (text: string) => string; decompress: (value: string) => string | null };

export type UrlStateOptions = {
  // key in the url
  param: string;
  codec: Codec;
  // where the query string lives. Default: the address bar. Tests pass an in-memory location
  location?: QueryLocation;
};

export type UrlState = {
  // document carried by the link, "" when there is none or it cannot be read
  read: () => string;
  // puts the document into the link (replaces the current history entry of the browser)
  write: (text: string) => void;
  // length of the query string as it is now, with the leading "?"
  searchLength: () => number;
  destroy: () => void;
};

export function createUrlState(options: UrlStateOptions): UrlState {
  const qp = createQueryParams(
    {
      svg: {
        default: "",
        key: options.param,
        // typing and dragging change the document many times a second: the library keeps such changes
        // and writes the url a moment later where the browser limits how often it may change
        fastChanging: true,
        encode: (value: string) => options.codec.compress(value),
        decode: (value: string) => {
          const text = options.codec.decompress(value);

          if (text === null || text === "") {
            // damaged value: the library falls back to the default
            throw new Error("urlstate: the value is not a compressed document");
          }

          return text;
        },
      },
    },
    undefined,
    options.location === undefined ? {} : { location: options.location },
  );

  const store = createLocationStore(qp);

  return {
    read: () => store.getParams().svg,
    write: (text) => store.setParam("svg", text),
    searchLength: () => {
      const search = store.getSearchParams().toString();

      return search === "" ? 0 : search.length + 1;
    },
    destroy: () => store.destroy(),
  };
}

/**
 * Pure: should the user be warned that the link got too long to open reliably?
 * total: length of the whole link.
 */
export function linkTooLong(total: number, warnLength: number): boolean {
  return total > warnLength;
}
