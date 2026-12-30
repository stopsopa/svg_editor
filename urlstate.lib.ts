/**
 * The document kept in the url, so the address is always a backup which can be copied.
 *
 * It is the hash (#data, nothing else in it): this part never leaves the browser, so the server doesn't get the drawing and doesn't
 * refuse long links. Older links have it in the query (?svg=...), they are read once and changed to the new form.
 *
 * Changing the hash doesn't load the page again, so another link opened in the same tab comes through onForeign().
 *
 * Compression is given from outside: lz-string has no ESM version, in the browser it is a global from a classic
 * script, in node a normal package. The lib doesn't have to know.
 */
import { browserLocation, createLocationStore, notify, onLocationChange } from "./queryparams/core/locationStore.ts";
import { createQueryParams, type QueryLocation } from "./queryparams/core/queryParams.ts";

export type UrlStateOptions = {
  param: string;
  debounceMs: number;
  compress: (text: string) => string;
  decompress: (text: string) => string | null;
  /** default: hash of the address bar */
  location?: QueryLocation;
  /** where older links have the document. Default: query of the address bar */
  legacy?: QueryLocation;
};

export type UrlState = {
  /** null: nothing in the url, or it is damaged (then broken() is true) */
  read: () => string | null;
  broken: () => boolean;
  /** written after a pause, many calls in a row end with one change of the url */
  write: (text: string) => void;
  /** writes immediately what is waiting */
  flush: () => void;
  /** the url was changed by somebody else: a link opened in this tab, back. null: nothing there, or damaged */
  onForeign: (listener: (text: string | null) => void) => () => void;
};

/** The whole hash is the value of one param. The library needs a query, so it gets one made from it */
export function wholeHash(param: string): QueryLocation {
  return {
    getSearch: () => {
      const hash = window.location.hash.slice(1);

      // "#?svg=data" was used for a short time
      return hash === "" || hash.startsWith("?") ? hash : `?${param}=${encodeURIComponent(plain(hash))}`;
    },
    setSearch: (search) => {
      const { pathname, search: query } = window.location;

      try {
        window.history.replaceState(
          window.history.state,
          "",
          `${pathname}${query}#${new URLSearchParams(search).get(param) || ""}`,
        );
      } catch {
        // Safari allows 100 changes in 10 seconds. Writing waits for a pause, so it is far from that, and the next
        // change writes the whole document again
      }

      notify();
    },
    subscribe: onLocationChange,
  };
}

/** some programs write "+" and "$" of a link as %2B and %24 */
function plain(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function createUrlState(options: UrlStateOptions): UrlState {
  const { param, debounceMs, compress, decompress } = options;

  const { location = wholeHash(param), legacy = options.location ? undefined : browserLocation } = options;

  let damaged = false;

  const storeIn = (place: QueryLocation) =>
    createLocationStore(
      createQueryParams(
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
        { location: place },
      ),
    );

  const store = storeIn(location);

  /** the last text which is known to be in the url, anything else was put there by somebody else */
  let known = store.getParams().document;

  if (legacy && !damaged) {
    const old = storeIn(legacy);

    const text = known || old.getParams().document;

    // a damaged one stays where it is, so it is not lost
    if (!damaged) {
      if (text !== known) {
        known = text;

        store.setParam("document", text);
      }

      old.remove();
    }
  }

  let waiting: string | null = null;

  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush(): void {
    clearTimeout(timer);

    if (waiting !== null) {
      known = waiting;

      waiting = null;

      store.setParam("document", known);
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
    onForeign: (listener) =>
      store.subscribe(({ document: text }) => {
        if (text === known) {
          return;
        }

        known = text;

        // what was waiting belongs to the previous address
        clearTimeout(timer);

        waiting = null;

        listener(text || null);
      }),
  };
}
