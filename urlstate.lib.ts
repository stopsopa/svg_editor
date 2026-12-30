/**
 * The document kept in the url, so the address is always a backup which can be copied.
 *
 * Compression is given from outside: lz-string has no ESM version, in the browser it is a global from a classic
 * script, in node a normal package. The lib doesn't have to know.
 */
import { createLocationStore } from "./queryparams/core/locationStore.ts";
import { createQueryParams, type QueryLocation } from "./queryparams/core/queryParams.ts";

export type UrlStateOptions = {
  param: string;
  debounceMs: number;
  compress: (text: string) => string;
  decompress: (text: string) => string | null;
  /** default: address bar */
  location?: QueryLocation;
};

export type UrlState = {
  /** null: nothing in the url, or it is damaged (then broken() is true) */
  read: () => string | null;
  broken: () => boolean;
  /** written after a pause, many calls in a row end with one change of the url */
  write: (text: string) => void;
  /** writes immediately what is waiting */
  flush: () => void;
};

export function createUrlState(options: UrlStateOptions): UrlState {
  const { param, debounceMs, compress, decompress, location } = options;

  let damaged = false;

  const params = createQueryParams(
    {
      document: {
        default: "",
        key: param,
        fastChanging: true,
        encode: (text) => (text === "" ? "" : compress(text)),
        decode: (value) => {
          const text = decompress(value);

          damaged = !text;

          return text || "";
        },
      },
    },
    undefined,
    location ? { location } : {},
  );

  const store = createLocationStore(params);

  let waiting: string | null = null;

  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush(): void {
    clearTimeout(timer);

    if (waiting !== null) {
      store.setParam("document", waiting);

      waiting = null;
    }
  }

  return {
    read: () => store.getParams().document || null,
    broken: () => damaged,
    write: (text) => {
      waiting = text;

      clearTimeout(timer);

      timer = setTimeout(flush, debounceMs);
    },
    flush,
  };
}
