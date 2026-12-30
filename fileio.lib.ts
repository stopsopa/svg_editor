/**
 * Getting documents in and out. Pure part: names of files, checks before reading, empty document.
 * Reading itself is always the same way: text -> document.setText() -> sanitize, there is no other entrance.
 */
import { formatNumber } from "./geometry.lib.ts";

/** Name for downloading: id of the root, then its title, then the default one */
export function fileNameFor(id: string | null, title: string | null, fallback: string): string {
  const clean = (text: string | null): string =>
    (text || "")
      .trim()
      .replace(/\.svg$/i, "")
      .replace(/[^\p{L}\p{N}._-]+/gu, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 80);

  const name = clean(id) || clean(title);

  return name ? `${name}.svg` : fallback;
}

/** null: can be read, text: why not */
export function refuseFile(file: { name: string; size: number; type: string }, maxBytes: number): string | null {
  if (!/\.svg$/i.test(file.name) && file.type !== "image/svg+xml") {
    return `"${file.name}" is not an SVG file`;
  }

  if (file.size > maxBytes) {
    return `"${file.name}" is too big: ${Math.ceil(file.size / 1024)} kB, limit is ${Math.floor(maxBytes / 1024)} kB`;
  }

  return null;
}

export function emptyDocument(width: number, height: number): string {
  if (!(width > 0 && height > 0)) {
    throw new Error(`size of a document has to be greater than 0, got ${width} x ${height}`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${formatNumber(width, 3)} ${formatNumber(height, 3)}"></svg>`;
}
